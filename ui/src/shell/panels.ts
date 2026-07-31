// Dockview content renderers. Dockview is framework-agnostic and drives the DOM
// imperatively, so panel contents are plain DOM built here rather than Solid
// components - this keeps the reactive surface out of the dock, which owns its
// own state. Editor panels host a live CodeMirror view; the terminal/problems/
// output panels are still placeholders (their own later milestones).
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { EditorView } from "@codemirror/view";

import type { Extension } from "@codemirror/state";

import { refreshBlame } from "../editor/blame";
import { createEditorView } from "../editor/editorView";
import { refreshGitGutter } from "../editor/gitGutter";
import { DEFAULT_LANGUAGE, type LanguageId } from "../editor/language";
import { documentSymbols, editorLspExtension } from "../editor/lsp/client";
import {
  type OutlineSymbol,
  symbolKindIcon,
  symbolPathAtPosition,
} from "../editor/lsp/outline";
import { MarkdownPreview } from "../editor/markdownPreview";
import { StickyScroll } from "../editor/stickyScroll";
import Problems from "../problems/Problems";
import SettingsPanel from "../settings/SettingsPanel";
import SideBar from "./SideBar";
import { SolidPanel } from "./SolidPanel";
import {
  documents,
  noteActiveEditorEdited,
  noteCursor,
  registerEditorView,
  resolvePanelDocument,
  revealEditorPosition,
  tabTitle,
  unregisterEditorView,
  type EditorPanelParams,
} from "../services/editor";
import { basename } from "../services/path";

// A minimal placeholder panel: a centered label naming what will eventually
// live here. `params.label` (falling back to the panel id) selects the text.
class PlaceholderPanel implements IContentRenderer {
  private readonly root: HTMLElement;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-panel-placeholder";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    const label =
      typeof params.params?.["label"] === "string"
        ? (params.params["label"] as string)
        : params.api.title ?? params.api.id;
    this.root.textContent = `${label} - placeholder`;
  }
}

// An editor tab: hosts one CodeMirror `EditorView` bound to a document in the
// shared model. The view is created on init and destroyed on dispose, so
// closing the tab releases the editor with no leak. The panel resolves its
// document from the persisted params, recreating an empty buffer if a reload
// emptied the in-memory model.
class EditorPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private view: EditorView | null = null;
  private docId: string | null = null;
  // The file path backing this editor (undefined for an untitled buffer) and a
  // debounce timer for recomputing the git gutter as the buffer is edited.
  private path: string | undefined;
  private gitTimer: number | undefined;
  // Breadcrumbs: the bar element, the document's cached LSP symbols, the current
  // 0-based cursor position, and a debounce timer for re-querying symbols after
  // edits. The editor host is the CodeMirror mount point below the bar.
  private breadcrumbs: HTMLElement | null = null;
  private editorHost: HTMLElement | null = null;
  private symbols: readonly OutlineSymbol[] = [];
  private cursorLine = 0;
  private cursorCharacter = 0;
  private symbolTimer: number | undefined;
  // Sticky-scroll overlay pinning the enclosing scope headers to the top.
  private sticky: StickyScroll | null = null;
  // The rendered-Markdown preview overlay and its toggle button, present only
  // for a markdown document (null otherwise).
  private preview: MarkdownPreview | null = null;
  private previewToggle: HTMLButtonElement | null = null;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-editor-panel";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    const panelParams = readEditorParams(params);
    const doc = resolvePanelDocument(params.api.id, panelParams);
    const panelApi = params.api;
    this.docId = doc.id;
    this.path = doc.path;
    // Connect a file-backed Rust/TypeScript/JavaScript document to its language
    // server. Guarded so a failed LSP setup never blocks opening the file.
    let lspExtension: Extension | undefined;
    try {
      lspExtension = editorLspExtension(doc) ?? undefined;
    } catch (error) {
      console.error("vibbi: failed to set up language server for editor", error);
    }
    // A breadcrumb bar tops the panel; the editor mounts in a host below it, so
    // the two stack vertically (the panel is a flex column).
    this.breadcrumbs = document.createElement("div");
    this.breadcrumbs.className = "vibbi-breadcrumbs";
    this.editorHost = document.createElement("div");
    this.editorHost.className = "vibbi-editor-host";
    this.root.append(this.breadcrumbs, this.editorHost);
    this.view = createEditorView(this.editorHost, doc, {
      onChange: (content) => {
        documents.updateContent(doc.id, content);
        // Reflect the dirty state in the tab title as the user types.
        panelApi.setTitle(tabTitle(doc.id));
        // Recompute the git gutter after edits settle.
        this.scheduleGitRefresh();
        // Symbols may have moved/changed; re-query them (debounced) for the
        // breadcrumbs and notify the Outline view to refresh too.
        this.scheduleSymbolRefresh();
        noteActiveEditorEdited();
      },
      onCursorChange: (line, character) => {
        this.cursorLine = line;
        this.cursorCharacter = character;
        this.renderBreadcrumbs();
        // Update the status bar's Ln/Col (only when this is the active doc).
        noteCursor(doc.id, line, character);
      },
      ...(lspExtension ? { lspExtension } : {}),
    });
    // Publish the live view so a search result can scroll it into position.
    registerEditorView(doc.id, this.view);
    // Sticky scroll pins the enclosing scope headers to the top of the editor as
    // it scrolls, jumping to a scope when its header row is clicked.
    this.sticky = new StickyScroll(
      this.editorHost,
      this.view,
      () => this.symbols,
      (symbol) => {
        if (this.docId) {
          revealEditorPosition(
            this.docId,
            symbol.selectionLine + 1,
            symbol.selectionCharacter + 1,
          );
        }
      },
    );
    // Seed the breadcrumbs (filename now, symbols once the server answers).
    this.renderBreadcrumbs();
    void this.refreshSymbols();
    // Seed the git gutter from the file's current state.
    this.refreshGit();
    // A markdown document gets a preview toggle "on the file" (top-right), like
    // Cursor / VS Code, flipping this tab between source and rendered preview.
    if (doc.languageId === "markdown") {
      this.preview = new MarkdownPreview(this.root, this.view, doc.path);
      this.previewToggle = this.createPreviewToggle();
      this.root.append(this.previewToggle);
    }
  }

  // Builds the floating source/preview toggle shown on a markdown editor.
  private createPreviewToggle(): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "vibbi-editor-preview-toggle";
    button.title = "Toggle Preview";
    button.setAttribute("aria-label", "Toggle Markdown Preview");
    const glyph = document.createElement("i");
    glyph.className = "codicon codicon-open-preview";
    glyph.setAttribute("aria-hidden", "true");
    button.append(glyph);
    button.addEventListener("click", () => this.togglePreview());
    return button;
  }

  // Flips between source and rendered preview, re-rendering from the current
  // buffer each time the preview is shown.
  private togglePreview(): void {
    if (!this.preview || !this.previewToggle) {
      return;
    }
    if (this.preview.showing) {
      this.preview.hide();
      this.previewToggle.classList.remove("active");
    } else {
      void this.preview.show();
      this.previewToggle.classList.add("active");
    }
  }

  // Debounces a git-gutter recompute so a burst of keystrokes triggers one diff.
  private scheduleGitRefresh(): void {
    window.clearTimeout(this.gitTimer);
    this.gitTimer = window.setTimeout(() => this.refreshGit(), 400);
  }

  // Recomputes the git gutter and the current-line blame for the backing file,
  // if any. A no-op for an untitled buffer (no path).
  private refreshGit(): void {
    if (this.view && this.path) {
      void refreshGitGutter(this.view, this.path);
      void refreshBlame(this.view, this.path);
    }
  }

  // Debounces a document-symbol re-query so a burst of edits triggers one fetch.
  private scheduleSymbolRefresh(): void {
    window.clearTimeout(this.symbolTimer);
    this.symbolTimer = window.setTimeout(() => void this.refreshSymbols(), 500);
  }

  // Re-queries the document's LSP symbols into the cache, then repaints the
  // breadcrumbs. A no-op-ish for a document with no server (returns an empty
  // tree), leaving the breadcrumbs at just the filename.
  private async refreshSymbols(): Promise<void> {
    const docId = this.docId;
    if (!docId) {
      return;
    }
    const doc = documents.get(docId);
    if (!doc) {
      return;
    }
    const next = await documentSymbols(doc);
    // The panel may have been disposed or rebound while the request was in
    // flight; only apply if this is still the same document.
    if (this.docId !== docId) {
      return;
    }
    this.symbols = next;
    this.renderBreadcrumbs();
    // Repaint sticky headers against the new symbols at the current scroll.
    this.sticky?.update();
  }

  // Repaints the breadcrumb bar: the file name, then the chain of symbols
  // containing the cursor, each clickable to jump to it.
  private renderBreadcrumbs(): void {
    const bar = this.breadcrumbs;
    const docId = this.docId;
    if (!bar || !docId) {
      return;
    }
    const doc = documents.get(docId);
    bar.replaceChildren();
    const fileName = doc ? basename(doc.title) : "";
    bar.append(this.breadcrumbItem(fileName, "symbol-file", null));

    const path = symbolPathAtPosition(this.symbols, this.cursorLine, this.cursorCharacter);
    for (const symbol of path) {
      bar.append(this.breadcrumbSeparator());
      bar.append(
        this.breadcrumbItem(symbol.name, symbolKindIcon(symbol.kind), symbol),
      );
    }
  }

  // One breadcrumb segment. A segment with a `symbol` is a button that jumps to
  // it; the leading file segment (symbol null) is a plain, non-interactive label.
  private breadcrumbItem(
    label: string,
    icon: string,
    symbol: OutlineSymbol | null,
  ): HTMLElement {
    const element = document.createElement(symbol ? "button" : "span");
    element.className = "vibbi-breadcrumb-item";
    const glyph = document.createElement("i");
    glyph.className = `codicon codicon-${icon}`;
    glyph.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = label;
    element.append(glyph, text);
    if (symbol && element instanceof HTMLButtonElement) {
      element.type = "button";
      element.addEventListener("click", () => {
        if (this.docId) {
          revealEditorPosition(
            this.docId,
            symbol.selectionLine + 1,
            symbol.selectionCharacter + 1,
          );
        }
      });
    }
    return element;
  }

  // The chevron between breadcrumb segments.
  private breadcrumbSeparator(): HTMLElement {
    const separator = document.createElement("i");
    separator.className = "codicon codicon-chevron-right vibbi-breadcrumb-sep";
    separator.setAttribute("aria-hidden", "true");
    return separator;
  }

  dispose(): void {
    window.clearTimeout(this.gitTimer);
    window.clearTimeout(this.symbolTimer);
    this.sticky?.dispose();
    this.sticky = null;
    this.breadcrumbs = null;
    this.editorHost = null;
    this.preview?.dispose();
    this.preview = null;
    this.previewToggle = null;
    if (this.docId && this.view) {
      unregisterEditorView(this.docId, this.view);
    }
    this.docId = null;
    this.view?.destroy();
    this.view = null;
  }
}

// Reads an editor panel's params, tolerating a restored panel whose params are
// incomplete by filling sensible defaults. The live document binding is keyed
// off the panel id, so no doc id is read here (see resolvePanelDocument).
function readEditorParams(params: GroupPanelPartInitParameters): EditorPanelParams {
  const raw = params.params ?? {};
  const languageId =
    typeof raw["languageId"] === "string"
      ? (raw["languageId"] as LanguageId)
      : DEFAULT_LANGUAGE;
  const title =
    typeof raw["title"] === "string"
      ? (raw["title"] as string)
      : params.api.title ?? params.api.id;
  const path = typeof raw["path"] === "string" ? (raw["path"] as string) : undefined;
  return { languageId, title, path };
}

// A renderer that defers its real module until the panel is first created, so
// heavy panel dependencies (Shiki, xterm, markdown-it) land in their own async
// chunks instead of the initial bundle. The wrapper root uses `display: contents`
// so the loaded panel's own element is the effective dock child, preserving the
// exact layout the eager panels had.
class LazyPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly load: () => Promise<IContentRenderer>;
  private inner: IContentRenderer | null = null;
  private disposed = false;
  private pendingLayout: { width: number; height: number } | null = null;
  private focusPending = false;

  constructor(load: () => Promise<IContentRenderer>) {
    this.load = load;
    this.root = document.createElement("div");
    this.root.className = "vibbi-lazy-panel";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    this.load()
      .then((inner) => {
        if (this.disposed) {
          inner.dispose?.();
          return;
        }
        this.inner = inner;
        this.root.append(inner.element);
        inner.init(params);
        if (this.pendingLayout && inner.layout) {
          inner.layout(this.pendingLayout.width, this.pendingLayout.height);
          this.pendingLayout = null;
        }
        if (this.focusPending) {
          inner.focus?.();
          this.focusPending = false;
        }
      })
      .catch((error: unknown) => {
        if (this.disposed) {
          return;
        }
        // A chunk that fails to load (corrupt cache, an updater swapping assets
        // mid-session) would otherwise leave a blank panel and an unhandled
        // rejection. Surface it so the user can recover by reopening the tab.
        console.error("vibbi: failed to load panel module", error);
        this.root.classList.add("vibbi-panel-error");
        // Surface the underlying error (not just a generic message) so a load
        // failure is diagnosable from the panel itself rather than only the
        // devtools console (which the packaged build does not expose).
        const detail = error instanceof Error ? error.message : String(error);
        this.root.textContent = `This panel failed to load: ${detail}. Close and reopen the tab to try again.`;
      });
  }

  layout(width: number, height: number): void {
    if (this.inner) {
      this.inner.layout?.(width, height);
    } else {
      this.pendingLayout = { width, height };
    }
  }

  focus(): void {
    if (this.inner) {
      this.inner.focus?.();
    } else {
      this.focusPending = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.inner?.dispose?.();
    this.inner = null;
  }
}

// The `createComponent` factory Dockview calls per panel, dispatching on the
// component name registered in `addPanel`. The side bar and editor are needed at
// first paint, so they stay eager; the browser, terminal, and chat panels load
// on demand.
export function createComponent(options: { name: string }): IContentRenderer {
  if (options.name === "sidebar") {
    return new SolidPanel(SideBar);
  }
  if (options.name === "editor") {
    return new EditorPanel();
  }
  if (options.name === "problems") {
    return new SolidPanel(Problems);
  }
  if (options.name === "settings") {
    return new SolidPanel(SettingsPanel);
  }
  if (options.name === "browser") {
    return new LazyPanel(() =>
      import("../browser/panel").then((m) => m.createBrowserPanel()),
    );
  }
  if (options.name === "terminal") {
    return new LazyPanel(() =>
      import("../terminal/panel").then((m) => m.createTerminalPanel()),
    );
  }
  if (options.name === "chat") {
    return new LazyPanel(() =>
      import("../chat/panel").then((m) => m.createChatPanel()),
    );
  }
  if (options.name === "diff") {
    return new LazyPanel(() =>
      import("../diff/panel").then((m) => m.createDiffPanel()),
    );
  }
  return new PlaceholderPanel();
}
