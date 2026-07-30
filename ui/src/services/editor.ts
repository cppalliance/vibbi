// The editor service: the bridge between the pure document model and the
// Dockview editor area. Opening a document mints a model entry (in the shared
// `DocumentStore`) and an editor tab bound to it; the tab's CodeMirror view is
// built by the panel renderer (see shell/panels.ts). This service owns the
// model-to-panel mapping and keeps the model's active/close state in step with
// Dockview's own tab events, so there is one source of truth for what is open.
//
// Documents are in-memory only this milestone (no filesystem); the built-in
// samples below give the editor real, highlightable content to open.
import type { DockviewApi } from "dockview-core";
import type { EditorView } from "@codemirror/view";

import { DocumentStore, type EditorDocument } from "../editor/documents";
import { revealPosition } from "../editor/editorView";
import { detectLanguageId, type LanguageId } from "../editor/language";
import { getDockApi } from "./dock";
import { editorGroupTarget } from "./editorGroup";
import { restoredEditorContent } from "./editorRestore";
import { readFile, writeFile } from "./fs";
import { notifyError, notifyInfo } from "./notifications";
import { EDITOR_PANEL_PREFIX, isEditorPanelId } from "./panelKind";
import { basename } from "./path";

// The single open-document model the whole app shares.
export const documents = new DocumentStore();

// Live CodeMirror views keyed by document id. The panel renderer registers a
// view on init and unregisters it on dispose, so this maps a document to the
// view currently showing it - used to reveal a line/column when opening a
// search result. It holds only mounted views, so a closed tab leaves no entry.
const editorViews = new Map<string, EditorView>();

// Records the live view for `docId`. Called by the editor panel on mount.
export function registerEditorView(docId: string, view: EditorView): void {
  editorViews.set(docId, view);
}

// Drops the view for `docId`. Called by the editor panel on teardown.
export function unregisterEditorView(docId: string): void {
  editorViews.delete(docId);
}

// Scrolls the view bound to `docId` to (`line`, `column`) when both are given
// and the view is mounted. A no-op otherwise (no target, or the view is not
// live yet), so callers can pass optional coordinates unconditionally.
function revealInEditor(docId: string, line?: number, column?: number): void {
  if (line === undefined) {
    return;
  }
  const view = editorViews.get(docId);
  if (view) {
    revealPosition(view, line, column ?? 1);
  }
}

// Panel id -> document id. A panel and its document share a lifetime; this map
// lets the tab-event handlers (activate, close) address the right document, and
// is rebound when a restored panel adopts a fresh document (see below).
const panelToDoc = new Map<string, string>();

// The params Dockview persists for an editor panel. `languageId` and `title`
// let a restored panel (after a reload, when the in-memory model is empty)
// recreate an equivalent document; the live model binding is keyed off the
// panel id (see resolvePanelDocument), not a persisted doc id. `path` is present
// only for a file-backed tab and is what session restore re-reads from disk to
// bring the tab back with its content (see services/editorRestore.ts); untitled
// buffers persist no path and are not restored.
export interface EditorPanelParams {
  readonly languageId: LanguageId;
  readonly title: string;
  readonly path?: string;
}

// Opens a document as a new editor tab and returns the model entry. The tab
// always joins an editor group (an existing one as a tab, else a fresh center
// group), never the reserved side bar or chat groups - see editorGroup.ts. It
// deliberately does NOT rely on the "active" group, which since the side bar
// and chat moved into the grid can be the tree or the agent. No-op-safe:
// without a mounted dock it still updates the model and returns the document
// (used in tests and non-Tauri previews).
export function openDocument(
  input: Parameters<DocumentStore["open"]>[0] = {},
): EditorDocument {
  const doc = documents.open(input);
  const api = getDockApi();
  if (!api) {
    return doc;
  }
  const panelId = `${EDITOR_PANEL_PREFIX}${doc.id}`;
  panelToDoc.set(panelId, doc.id);
  const params: EditorPanelParams = {
    languageId: doc.languageId,
    title: doc.title,
    // Persist the file path (when file-backed) so session restore can re-read
    // the content on the next launch; undefined for an untitled buffer.
    path: doc.path,
  };
  api.addPanel({
    id: panelId,
    component: "editor",
    title: doc.title,
    params: { ...params },
    position: editorGroupTarget(api),
  });
  return doc;
}

// Resolves the document a panel should show, given the params Dockview restored
// it with. Reuse is keyed off the STABLE panel id, not the persisted
// `params.docId`: `openDocument` binds `panelToDoc` before the renderer mounts,
// so a live panel returns its already-bound document. A restored panel (after a
// reload, when the model is empty and its cross-session docId could otherwise
// collide with a freshly minted id) instead opens a fresh buffer with the
// persisted title, language, and path and binds it by panel id. For a
// file-backed panel whose content session restore already re-read from disk
// (see editorRestore.ts), the buffer opens with that content; an untitled or
// unreadable panel opens empty and is dropped by the restore reconcile. Called
// by the panel renderer on init.
export function resolvePanelDocument(
  panelId: string,
  params: EditorPanelParams,
): EditorDocument {
  const boundId = panelToDoc.get(panelId);
  if (boundId) {
    const existing = documents.get(boundId);
    if (existing) {
      return existing;
    }
  }
  const doc = documents.open({
    title: params.title,
    languageId: params.languageId,
    path: params.path,
    content: restoredEditorContent(panelId),
  });
  panelToDoc.set(panelId, doc.id);
  return doc;
}

// Subscribes the model to a dock's tab events so activating a tab activates its
// document and closing a tab disposes it (the CodeMirror view is destroyed by
// the panel renderer). Returns a disposer to be called on dock teardown.
export function attachEditorTracking(api: DockviewApi): () => void {
  const activeSub = api.onDidActivePanelChange((event) => {
    const panel = event.panel;
    if (!panel) {
      return;
    }
    const docId = panelToDoc.get(panel.id);
    if (docId) {
      documents.setActive(docId);
    }
  });
  const removeSub = api.onDidRemovePanel((panel) => {
    const docId = panelToDoc.get(panel.id);
    if (docId) {
      documents.close(docId);
      panelToDoc.delete(panel.id);
    }
  });
  return () => {
    activeSub.dispose();
    removeSub.dispose();
  };
}

// The panel id currently bound to `docId`, or undefined when none is. The
// reverse of `panelToDoc`, used to retitle or activate a document's tab.
function panelIdForDoc(docId: string): string | undefined {
  for (const [panelId, boundDocId] of panelToDoc) {
    if (boundDocId === docId) {
      return panelId;
    }
  }
  return undefined;
}

// The tab title for a document: its title, prefixed with a bullet when the
// document has unsaved edits. This is the single place the dirty indicator is
// composed, so tabs and any future title consumer agree.
export function tabTitle(docId: string): string {
  const doc = documents.get(docId);
  if (!doc) {
    return "";
  }
  return documents.isDirty(docId) ? `\u25CF ${doc.title}` : doc.title;
}

// Updates a document's Dockview tab title to reflect its current dirty state.
// A no-op when the dock is not mounted or the document has no open panel.
export function refreshTabTitle(docId: string): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const panelId = panelIdForDoc(docId);
  if (!panelId) {
    return;
  }
  api.getPanel(panelId)?.api.setTitle(tabTitle(docId));
}

// Opens the file at `path` in an editor tab with its real content and detected
// language. If the file is already open, its existing tab is activated instead
// of opening a duplicate. When `line` (and optionally `column`, both 1-based)
// are given, the editor scrolls to that position - the path a search result
// takes to jump into the file. Returns the document, or undefined when the read
// fails (a notification is shown in that case).
export async function openFile(
  path: string,
  line?: number,
  column?: number,
): Promise<EditorDocument | undefined> {
  const existing = documents.findByPath(path);
  if (existing) {
    documents.setActive(existing.id);
    const panelId = panelIdForDoc(existing.id);
    if (panelId) {
      getDockApi()?.getPanel(panelId)?.api.setActive();
    }
    revealInEditor(existing.id, line, column);
    return existing;
  }
  try {
    const content = await readFile(path);
    const doc = openDocument({
      title: basename(path),
      path,
      content,
      languageId: detectLanguageId(path),
    });
    revealInEditor(doc.id, line, column);
    return doc;
  } catch (err) {
    notifyError(`Failed to open ${basename(path)}`);
    console.warn("read_file failed", path, err);
    return undefined;
  }
}

// Saves the active document to disk via `write_file`, then clears its dirty
// state and refreshes its tab title. An untitled (pathless) document cannot be
// saved this milestone (Save As is out of scope), so it is reported and
// skipped. Returns whether a save was performed.
export async function saveActiveDocument(): Promise<boolean> {
  const doc = documents.active();
  if (!doc) {
    return false;
  }
  if (!doc.path) {
    notifyInfo("Cannot save an untitled buffer yet");
    return false;
  }
  try {
    await writeFile(doc.path, doc.content);
    documents.markSaved(doc.id);
    refreshTabTitle(doc.id);
    return true;
  } catch (err) {
    notifyError(`Failed to save ${doc.title}`);
    console.warn("write_file failed", doc.path, err);
    return false;
  }
}

// Closes the active editor tab, if the currently active dock panel is one.
// Returns whether a tab was closed - false when the dock is absent or the
// active panel is not an editor (e.g. the side bar or a chat tab), so a caller
// can report "nothing to close". Removing the panel disposes its document via
// the tab-remove tracking (attachEditorTracking). This is the Close Editor
// (Ctrl+W) recovery path.
export function closeActiveEditor(): boolean {
  const api = getDockApi();
  if (!api) {
    return false;
  }
  const active = api.activePanel;
  if (!active || !isEditorPanelId(active.id)) {
    return false;
  }
  api.removePanel(active);
  return true;
}

// A built-in sample buffer, opened as an untitled document for demonstration
// until real files can be opened from disk in a later milestone.
export interface SampleDocument {
  readonly title: string;
  readonly languageId: LanguageId;
  readonly content: string;
}

// The sample buffers offered by the "Go to File" quick-open placeholder, keyed
// by a stable id. Small on purpose - enough to show highlighting per language.
export const SAMPLE_DOCUMENTS: Readonly<Record<string, SampleDocument>> = {
  welcome: {
    title: "welcome.md",
    languageId: "markdown",
    content: [
      "# Welcome to vibbi",
      "",
      "This is an in-memory sample buffer. Real files open from disk in a",
      "later milestone.",
      "",
      "- Syntax highlighting per language",
      "- `Ctrl+F` for in-editor search",
      "- Basic autocomplete (keywords + words in the document)",
      "",
      "Open more samples from **Go to File** (`Ctrl+P`).",
      "",
    ].join("\n"),
  },
  main_rs: {
    title: "main.rs",
    languageId: "rust",
    content: [
      "fn main() {",
      '    let greeting = "hello from vibbi";',
      "    for word in greeting.split_whitespace() {",
      '        println!("{word}");',
      "    }",
      "}",
      "",
    ].join("\n"),
  },
  sample_ts: {
    title: "sample.ts",
    languageId: "typescript",
    content: [
      "interface Point {",
      "  x: number;",
      "  y: number;",
      "}",
      "",
      "function distance(a: Point, b: Point): number {",
      "  return Math.hypot(a.x - b.x, a.y - b.y);",
      "}",
      "",
      "console.log(distance({ x: 0, y: 0 }, { x: 3, y: 4 }));",
      "",
    ].join("\n"),
  },
  config_json: {
    title: "config.json",
    languageId: "json",
    content: [
      "{",
      '  "name": "vibbi",',
      '  "version": "0.0.0",',
      '  "features": ["editor", "docking", "browser"]',
      "}",
      "",
    ].join("\n"),
  },
};

// Opens a built-in sample by its key, or a new untitled buffer when the key is
// unknown. Returns the opened document.
export function openSample(key: string): EditorDocument {
  const sample = SAMPLE_DOCUMENTS[key];
  if (!sample) {
    return openDocument();
  }
  return openDocument({
    title: sample.title,
    languageId: sample.languageId,
    content: sample.content,
  });
}

// Opens a fresh untitled document (the "New File" command).
export function newUntitledDocument(): EditorDocument {
  return openDocument();
}
