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
import { editorLspExtension } from "../editor/lsp/client";
import { MarkdownPreview } from "../editor/markdownPreview";
import Problems from "../problems/Problems";
import SideBar from "./SideBar";
import { SolidPanel } from "./SolidPanel";
import {
  documents,
  registerEditorView,
  resolvePanelDocument,
  tabTitle,
  unregisterEditorView,
  type EditorPanelParams,
} from "../services/editor";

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
    this.view = createEditorView(this.root, doc, {
      onChange: (content) => {
        documents.updateContent(doc.id, content);
        // Reflect the dirty state in the tab title as the user types.
        panelApi.setTitle(tabTitle(doc.id));
        // Recompute the git gutter after edits settle.
        this.scheduleGitRefresh();
      },
      ...(lspExtension ? { lspExtension } : {}),
    });
    // Publish the live view so a search result can scroll it into position.
    registerEditorView(doc.id, this.view);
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

  dispose(): void {
    window.clearTimeout(this.gitTimer);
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
