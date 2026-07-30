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
import type { IDisposable } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import {
  closeTerminal,
  createTerminal,
  resizeTerminal,
  subscribeTerminalData,
  writeTerminal,
} from "../services/terminal";

// A fitted terminal grid size in character cells.
interface GridSize {
  readonly cols: number;
  readonly rows: number;
}

// The fallback grid used when the container has no measurable size yet.
const FALLBACK_GRID: GridSize = { cols: 80, rows: 24 };

class TerminalPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly term: Terminal;
  private readonly fitAddon: FitAddon;

  // The backend session id, null until `createTerminal` resolves.
  private terminalId: number | null = null;
  // Output chunks that arrived before the id was known, flushed once it is.
  private pending: Array<{ id: number; data: Uint8Array }> = [];

  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private onData: IDisposable | null = null;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-terminal-panel";

    this.term = new Terminal({
      convertEol: false,
      cursorBlink: true,
      fontFamily: "ui-monospace, Consolas, 'Cascadia Mono', monospace",
      fontSize: 13,
      // Cursor Dark Anysphere palette, kept in step with tokens.css. Literal
      // values because xterm's theme takes concrete colours, not CSS vars:
      // background `--bg-content` #181818, near-white base #E4E4E4, and an ANSI
      // palette drawn from the same accent/syntax colours the editor uses.
      theme: {
        background: "#181818",
        foreground: "#E4E4E4",
        cursor: "#E4E4E4",
        cursorAccent: "#181818",
        selectionBackground: "rgba(228, 228, 228, 0.18)",
        black: "#181818",
        red: "#E34671",
        green: "#A8CC7C",
        yellow: "#F8C762",
        blue: "#81A1C1",
        magenta: "#AAA0FA",
        cyan: "#82D2CE",
        white: "#D6D6DD",
        brightBlack: "#6D6D6D",
        brightRed: "#E9628A",
        brightGreen: "#B8D98C",
        brightYellow: "#FBD37A",
        brightBlue: "#87A6C4",
        brightMagenta: "#BBB2FC",
        brightCyan: "#92E0DC",
        brightWhite: "#FFFFFF",
      },
    });
    this.fitAddon = new FitAddon();
    this.term.loadAddon(this.fitAddon);
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(_params: GroupPanelPartInitParameters): void {
    this.term.open(this.root);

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

    this.resizeObserver = new ResizeObserver(() => this.syncSize());
    this.resizeObserver.observe(this.root);

    // The container has no measured size until the first layout pass; create
    // the PTY at the fitted size once it does.
    requestAnimationFrame(() => this.start());
  }

  // Dockview calls this on every panel resize; keep the fit and PTY in step.
  layout(_width: number, _height: number): void {
    this.syncSize();
  }

  dispose(): void {
    this.disposed = true;
    if (this.terminalId !== null) {
      void closeTerminal(this.terminalId);
      this.terminalId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.onData?.dispose();
    this.onData = null;
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    this.term.dispose();
  }

  // Creates the backend PTY at the current fitted size and begins routing its
  // output. Handles the panel being disposed before creation resolves.
  private start(): void {
    const size = this.fit() ?? FALLBACK_GRID;
    void createTerminal(size.cols, size.rows).then((id) => {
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
          this.term.write(chunk.data);
        }
      }
      this.pending = [];
    });
  }

  // Routes an output chunk: write it if it is ours, buffer it if our id is not
  // yet known, and ignore other terminals' output.
  private handleChunk(id: number, data: Uint8Array): void {
    if (this.terminalId === id) {
      this.term.write(data);
    } else if (this.terminalId === null) {
      this.pending.push({ id, data });
    }
  }

  // Fits the terminal to its container, returning the resulting grid, or null
  // when the container has no usable size yet.
  private fit(): GridSize | null {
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

  // Refits on a container size change and forwards the new size to the PTY.
  private syncSize(): void {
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
