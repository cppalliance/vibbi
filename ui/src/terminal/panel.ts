// The terminal Dockview panel: an @xterm/xterm terminal wired to a backend PTY
// session. Dockview drives panel contents imperatively, so this is plain DOM
// (matching the editor and browser panels), not a Solid component.
//
// The lifecycle mirrors the browser panel's race-safe pattern. On init the
// panel opens an xterm view, subscribes to backend output (buffering chunks
// until its terminal id is known, since the id is minted only when
// `createTerminal` resolves), then creates the PTY at the fitted size. Xterm
// input is forwarded to the backend; backend output is written to xterm; a
// ResizeObserver keeps the fit addon and the PTY size in step. On dispose the
// session is closed, the xterm view destroyed, and the subscription released -
// with the same "disposed before the listen promise resolved" guard the
// Explorer and browser panel use, so nothing leaks.
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import type { IDisposable, ILink, ILinkProvider } from "@xterm/xterm";
import type { ISearchOptions } from "@xterm/addon-search";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { WebglAddon } from "@xterm/addon-webgl";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import {
  TERMINAL_PROFILE_PARAM,
  closeTerminal,
  createTerminal,
  resizeTerminal,
  subscribeTerminalData,
  writeTerminal,
} from "../services/terminal";
import { openFile } from "../services/editor";
import { openExternalUrl } from "../services/opener";
import { anysphereBase, anysphereSyntax } from "../editor/theme";
import { TerminalFindWidget } from "./findWidget";
import { FrameCoalescer } from "./frameCoalescer";
import { findPathLinks } from "./pathLinks";
import { WriteCoalescer, rafScheduler } from "./writeCoalescer";

// A fitted terminal grid size in character cells.
interface GridSize {
  readonly cols: number;
  readonly rows: number;
}

// The fallback grid used when the container has no measurable size yet.
const FALLBACK_GRID: GridSize = { cols: 80, rows: 24 };

// The terminal's default font, used only if the design tokens cannot be read.
const FALLBACK_FONT_FAMILY = "ui-monospace, Consolas, 'Cascadia Mono', monospace";
const FALLBACK_FONT_SIZE = 13;

// Search match highlight colours. The addon paints decorations directly (it
// needs concrete `#RRGGBB` strings, not CSS variables), so these resolve from
// the same shared Anysphere source as the terminal theme to stay in step with
// the editor's find widget: matches use the editor selection background, the
// active match the accent, borders the accent hover.
const SEARCH_MATCH_BG = "#163761"; // --selection-bg (editor.selectionBackground)
const SEARCH_OPTIONS: ISearchOptions = {
  decorations: {
    matchBackground: SEARCH_MATCH_BG,
    matchBorder: anysphereBase.accent,
    matchOverviewRuler: anysphereBase.accent,
    activeMatchBackground: anysphereBase.accent,
    activeMatchBorder: anysphereBase.accentHover,
    activeMatchColorOverviewRuler: anysphereBase.accentHover,
  },
};

// Reads a design token (a CSS custom property) off the document root, returning
// its trimmed value or the empty string when unset. xterm needs concrete
// strings at construction, so the font tokens are resolved here rather than
// referenced as `var(...)`. `--font-mono` is read directly because
// getPropertyValue does not resolve the `var()` in `--vibbi-font-mono`.
function readToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// The monospace font family from the shared `--font-mono` token, matching the
// editor surface, or the literal fallback when the token is unavailable.
function terminalFontFamily(): string {
  return readToken("--font-mono") || FALLBACK_FONT_FAMILY;
}

// The terminal font size in px from the shared `--vibbi-font-size` token (13px),
// or the literal fallback when the token cannot be parsed.
function terminalFontSize(): number {
  const size = Number.parseInt(readToken("--vibbi-font-size"), 10);
  return Number.isFinite(size) ? size : FALLBACK_FONT_SIZE;
}

class TerminalPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly term: Terminal;
  private readonly fitAddon: FitAddon;
  // Batches backend output into one `term.write` per animation frame.
  private readonly coalescer: WriteCoalescer;
  // Collapses a burst of resize/layout events into one fit per frame.
  private readonly fitCoalescer: FrameCoalescer;
  // Full-buffer search (Ctrl+F find widget) over the terminal scrollback.
  private readonly search: SearchAddon;
  private readonly findWidget: TerminalFindWidget;
  private searchResults: IDisposable | null = null;

  // The backend session id, null until `createTerminal` resolves.
  private terminalId: number | null = null;
  // The shell profile this panel launches, from its Dockview params; undefined
  // launches the platform default shell.
  private profileId: string | undefined = undefined;
  // Output chunks that arrived before the id was known, flushed once it is.
  private pending: Array<{ id: number; data: Uint8Array }> = [];

  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private onData: IDisposable | null = null;
  // The GPU renderer, null until loaded and again after a context-loss fallback.
  private webglAddon: WebglAddon | null = null;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-terminal-panel";

    this.term = new Terminal({
      convertEol: false,
      cursorBlink: true,
      // Opt into xterm's proposed API, required by the addons we use at init:
      // the Unicode 11 width provider and SearchAddon.onDidChangeResults (the
      // find widget's match count). Without it, loading them throws and the
      // whole terminal panel fails to load.
      allowProposedApi: true,
      fontFamily: terminalFontFamily(),
      fontSize: terminalFontSize(),
      // The palette resolves from the single Anysphere token source in
      // `editor/theme.ts` (chrome base + syntax colours) so the terminal cannot
      // drift from the editor and chrome. xterm needs concrete colour strings,
      // so the shared constants are read here. Slots with no design token - the
      // ANSI "bright" variants and the terminal-specific selection alpha - keep
      // their literal value with a note.
      theme: {
        background: anysphereBase.background,
        foreground: anysphereBase.foreground,
        cursor: anysphereBase.foreground,
        cursorAccent: anysphereBase.background,
        selectionBackground: "rgba(228, 228, 228, 0.18)", // no token: terminal selection alpha
        black: anysphereBase.background,
        red: anysphereSyntax.invalid,
        green: anysphereSyntax.string,
        yellow: anysphereSyntax.number,
        blue: anysphereBase.accent,
        magenta: anysphereSyntax.keyword,
        cyan: anysphereSyntax.type,
        white: anysphereSyntax.property,
        brightBlack: anysphereSyntax.comment,
        brightRed: "#E9628A", // no token: brightened red
        brightGreen: "#B8D98C", // no token: brightened green
        brightYellow: "#FBD37A", // no token: brightened yellow
        brightBlue: anysphereBase.accentHover,
        brightMagenta: "#BBB2FC", // no token: brightened magenta
        brightCyan: "#92E0DC", // no token: brightened cyan
        brightWhite: "#FFFFFF", // no token: pure white
      },
    });
    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
    this.coalescer = new WriteCoalescer((data) => this.term.write(data), rafScheduler);
    this.fitCoalescer = new FrameCoalescer(() => this.performFit(), rafScheduler);

    // Unicode 11 width tables must be active before any content is written so
    // wide characters, emoji, and CJK measure to the right cell count. The
    // addon is loaded here (before `open`) and made active immediately, matching
    // VS Code's recommended `terminal.integrated.unicodeVersion: "11"`.
    this.term.loadAddon(new Unicode11Addon());
    this.term.unicode.activeVersion = "11";

    this.search = new SearchAddon();
    this.term.loadAddon(this.search);
    this.findWidget = new TerminalFindWidget({
      onSearch: (query) => this.runSearch(query),
      onNext: (query) => this.findNext(query),
      onPrevious: (query) => this.findPrevious(query),
      onClose: () => this.closeFind(),
    });
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    // The chosen shell profile rides in on the panel params (set by the "+"
    // dropdown); a restored or default terminal carries none and launches the
    // default shell.
    const rawProfile: unknown = params.params?.[TERMINAL_PROFILE_PARAM];
    this.profileId = typeof rawProfile === "string" ? rawProfile : undefined;

    this.term.open(this.root);

    // The WebGL renderer must be loaded after the terminal is mounted so its
    // canvas exists. Matches Cursor/VS Code's `gpuAcceleration: auto` default.
    this.loadWebglRenderer();

    // Links: URLs open in the system browser (never the app webview), file
    // paths open in the editor. Both activate on Ctrl/Cmd+click like VS Code.
    this.term.loadAddon(
      new WebLinksAddon((event, uri) => {
        if (event.ctrlKey || event.metaKey) {
          openExternalUrl(uri);
        }
      }),
    );
    this.term.registerLinkProvider(this.createPathLinkProvider());

    // The find widget overlays the terminal; keep search results in step with
    // its match-count readout.
    this.root.appendChild(this.findWidget.element);
    this.searchResults = this.search.onDidChangeResults((results) =>
      this.findWidget.setResults(results),
    );

    // Ctrl+F (Cmd+F on macOS) opens the find widget while the terminal is
    // focused; returning false stops xterm from treating it as input.
    this.term.attachCustomKeyEventHandler((event) => {
      if (
        event.type === "keydown" &&
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        (event.key === "f" || event.key === "F")
      ) {
        this.findWidget.show();
        return false;
      }
      return true;
    });

    // Forward keystrokes once the session exists; input before then is dropped,
    // and no input can arrive before the user focuses a live terminal.
    this.onData = this.term.onData((data) => {
      if (this.terminalId !== null) {
        void writeTerminal(this.terminalId, data);
      }
    });

    // Subscribe before creating the session so no early output is missed;
    // route on the id once known, buffering until then.
    void subscribeTerminalData((id, data) => this.handleChunk(id, data)).then((un) => {
      if (this.disposed) {
        un();
      } else {
        this.unlisten = un;
      }
    });

    this.resizeObserver = new ResizeObserver(() => this.fitCoalescer.request());
    this.resizeObserver.observe(this.root);

    // The container has no measured size until the first layout pass; create
    // the PTY at the fitted size once it does.
    requestAnimationFrame(() => this.start());
  }

  // Dockview calls this on every panel resize; a burst of layout calls coalesces
  // into one fit on the next frame so measurement and PTY resizes never thrash.
  layout(_width: number, _height: number): void {
    this.fitCoalescer.request();
  }

  // Loads the GPU renderer, falling back silently to the default DOM renderer
  // when WebGL is unavailable or its context is lost, so the terminal never
  // crashes over rendering. Mirrors Cursor/VS Code automatic DOM fallback.
  private loadWebglRenderer(): void {
    let addon: WebglAddon;
    try {
      addon = new WebglAddon();
    } catch (err) {
      console.warn("terminal WebGL renderer unavailable; using DOM renderer", err);
      return;
    }
    // A lost context (GPU reset, driver crash, backgrounded tab) invalidates the
    // renderer; drop the addon and let xterm fall back to the DOM renderer.
    addon.onContextLoss(() => {
      addon.dispose();
      if (this.webglAddon === addon) {
        this.webglAddon = null;
      }
    });
    try {
      this.term.loadAddon(addon);
      this.webglAddon = addon;
    } catch (err) {
      console.warn("terminal WebGL renderer failed to initialise; using DOM renderer", err);
      addon.dispose();
    }
  }

  // Runs an incremental search as the query changes, clearing highlights when
  // the query is emptied so nothing lingers.
  private runSearch(query: string): void {
    if (query.length === 0) {
      this.search.clearDecorations();
      this.findWidget.setResults(undefined);
      return;
    }
    this.search.findNext(query, { ...SEARCH_OPTIONS, incremental: true });
  }

  private findNext(query: string): void {
    if (query.length > 0) {
      this.search.findNext(query, SEARCH_OPTIONS);
    }
  }

  private findPrevious(query: string): void {
    if (query.length > 0) {
      this.search.findPrevious(query, SEARCH_OPTIONS);
    }
  }

  // Hides the find widget, clears its highlights, and returns focus to the
  // terminal so typing resumes immediately.
  private closeFind(): void {
    this.findWidget.hide();
    this.search.clearDecorations();
    this.term.focus();
  }

  // Builds the file-path link provider: for each buffer row it runs the pure
  // parser over the row's text and turns each detected path into a link that
  // opens the file in the editor (at the line/column when present) on
  // Ctrl/Cmd+click. Paths are ASCII so character offsets map directly onto
  // xterm's 1-based columns (start inclusive, end inclusive).
  private createPathLinkProvider(): ILinkProvider {
    return {
      provideLinks: (bufferLineNumber, callback) => {
        const bufferLine = this.term.buffer.active.getLine(bufferLineNumber - 1);
        if (!bufferLine) {
          callback(undefined);
          return;
        }
        const text = bufferLine.translateToString(true);
        const found = findPathLinks(text);
        if (found.length === 0) {
          callback(undefined);
          return;
        }
        const links: ILink[] = found.map((match) => ({
          text: match.path,
          range: {
            start: { x: match.start + 1, y: bufferLineNumber },
            end: { x: match.end, y: bufferLineNumber },
          },
          activate: (event) => {
            if (event.ctrlKey || event.metaKey) {
              void openFile(match.path, match.line, match.column);
            }
          },
        }));
        callback(links);
      },
    };
  }

  dispose(): void {
    this.disposed = true;
    this.searchResults?.dispose();
    this.searchResults = null;
    this.findWidget.dispose();
    if (this.terminalId !== null) {
      void closeTerminal(this.terminalId);
      this.terminalId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    // Cancel any pending fit frame so no resize lands after teardown.
    this.fitCoalescer.dispose();
    this.onData?.dispose();
    this.onData = null;
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    // Drain any buffered output and cancel the pending frame before tearing the
    // terminal down, so no coalesced write lands after disposal.
    this.coalescer.dispose();
    this.webglAddon?.dispose();
    this.webglAddon = null;
    this.term.dispose();
  }

  // Creates the backend PTY at the current fitted size and begins routing its
  // output. Handles the panel being disposed before creation resolves.
  private start(): void {
    const size = this.fit() ?? FALLBACK_GRID;
    void createTerminal(size.cols, size.rows, this.profileId).then((id) => {
      if (id === null) {
        return;
      }
      if (this.disposed) {
        void closeTerminal(id);
        return;
      }
      this.terminalId = id;
      for (const chunk of this.pending) {
        if (chunk.id === id) {
          this.coalescer.push(chunk.data);
        }
      }
      this.pending = [];
    });
  }

  // Routes an output chunk: write it if it is ours, buffer it if our id is not
  // yet known, and ignore other terminals' output.
  private handleChunk(id: number, data: Uint8Array): void {
    if (this.terminalId === id) {
      this.coalescer.push(data);
    } else if (this.terminalId === null) {
      this.pending.push({ id, data });
    }
  }

  // Fits the terminal to its container, returning the resulting grid, or null
  // when the container has no usable size yet. A zero-size or detached container
  // (an offscreen tab, a panel mid-teardown) makes the fit addon measure against
  // a zero cell area and compute a bogus grid, so skip the fit entirely until
  // the panel has real dimensions.
  private fit(): GridSize | null {
    if (this.root.clientWidth === 0 || this.root.clientHeight === 0) {
      return null;
    }
    try {
      this.fitAddon.fit();
    } catch {
      return null;
    }
    const { cols, rows } = this.term;
    if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 1 || rows < 1) {
      return null;
    }
    return { cols, rows };
  }

  // The coalesced fit body: refits to the current container size and forwards
  // the new grid to the PTY. Runs at most once per frame via `fitCoalescer`.
  private performFit(): void {
    const size = this.fit();
    if (size && this.terminalId !== null) {
      void resizeTerminal(this.terminalId, size.cols, size.rows);
    }
  }
}

// Factory for the Dockview "terminal" component.
export function createTerminalPanel(): IContentRenderer {
  return new TerminalPanel();
}
