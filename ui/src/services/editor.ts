// The editor service: the bridge between the pure document model and the
// Dockview editor area. Opening a document mints a model entry (in the shared
// `DocumentStore`) and an editor tab bound to it; the tab's CodeMirror view is
// built by the panel renderer (see shell/panels.ts). This service owns the
// model-to-panel mapping and keeps the model's active/close state in step with
// Dockview's own tab events, so there is one source of truth for what is open.
// Documents are backed by a file (opened from disk via `openFile`) or an
// untitled in-memory buffer; either way the model tracks them uniformly.
import type { DockviewApi } from "dockview-core";
import type { EditorView } from "@codemirror/view";
import { createSignal } from "solid-js";

import { DocumentStore, type EditorDocument } from "../editor/documents";
import { revealPosition } from "../editor/editorView";
import { detectLanguageId, type LanguageId } from "../editor/language";
import { unregisterView, viewForDoc } from "../editor/viewSync";
import { getDockApi } from "./dock";
import { editorGroupTarget } from "./editorGroup";
import { restoredEditorContent } from "./editorRestore";
import { readFile, writeFile } from "./fs";
import { notifyError, notifyInfo } from "./notifications";
import { EDITOR_PANEL_PREFIX, isEditorPanelId } from "./panelKind";
import { basename } from "./path";

// The single open-document model the whole app shares.
export const documents = new DocumentStore();

// The active editor's document as a reactive signal, so Solid views (the
// Outline) can follow the focused editor. The `DocumentStore` is intentionally
// non-reactive (a pure model), so this signal mirrors its active document,
// updated from Dockview's tab activation/removal events in `attachEditorTracking`.
const [activeEditorDoc, setActiveEditorDoc] = createSignal<EditorDocument | null>(
  null,
);
export { activeEditorDoc };

// Bumped whenever the active editor's content changes, so views derived from the
// active document's symbols (the Outline) can re-query. Consumers coalesce the
// bursts; this is just an edit "tick".
const [activeEditorEdited, setActiveEditorEdited] = createSignal(0);
export { activeEditorEdited };

// Signals that the active editor's content changed (called from the panel's
// change handler). Only the focused editor receives input, so this always refers
// to the active document.
export function noteActiveEditorEdited(): void {
  setActiveEditorEdited((tick) => tick + 1);
}

// The active editor's primary cursor as 1-based (line, column), for the status
// bar. Defaults to the document start until the active editor reports.
const [activeCursor, setActiveCursor] = createSignal<{
  line: number;
  column: number;
}>({ line: 1, column: 1 });
export { activeCursor };

// Records the cursor position reported by an editor, but only when it is the
// active document, so the status bar tracks the focused editor. Converts the
// panel's 0-based (line, character) to the status bar's 1-based (line, column).
export function noteCursor(docId: string, line: number, character: number): void {
  if (docId === documents.activeId) {
    setActiveCursor({ line: line + 1, column: character + 1 });
  }
}

// The 1-based (line, column) of a mounted view's primary cursor, or null when no
// view is mounted for `docId`. Used to refresh the status bar on tab activation
// (where no selection event fires).
function cursorOfView(docId: string): { line: number; column: number } | null {
  const view = viewForDoc(docId);
  if (!view) {
    return null;
  }
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1 };
}

// The live CodeMirror view of the active editor, or null when nothing is open
// (or its view is not mounted). Lets command handlers run editor actions - the
// LSP rename/format/jump commands - against the focused editor.
export function activeEditorView(): EditorView | null {
  const doc = activeEditorDoc();
  return doc ? (viewForDoc(doc.id) ?? null) : null;
}

// Scrolls the mounted view of `docId` to a 1-based (`line`, `column`). Public
// entry for the Outline's click-to-jump; a no-op when no view is mounted.
export function revealEditorPosition(
  docId: string,
  line: number,
  column: number,
): void {
  revealInEditor(docId, line, column);
}

// The live views per document are tracked by the viewSync module, which also
// mirrors edits between a document's views when it is split across groups. These
// re-exports keep the panel renderer's call sites (register on mount, unregister
// on teardown) pointed at one place.
export { registerView as registerEditorView } from "../editor/viewSync";

// Drops a view for `docId` (the panel renderer passes the exact view, since a
// split document has several). Returns nothing; close-on-last-panel is driven by
// the panel bookkeeping below, not the view count.
export function unregisterEditorView(docId: string, view: EditorView): void {
  unregisterView(docId, view);
}

// Scrolls a live view of `docId` to (`line`, `column`) when both are given and a
// view is mounted. A no-op otherwise (no target, or no live view yet), so
// callers can pass optional coordinates unconditionally.
function revealInEditor(docId: string, line?: number, column?: number): void {
  if (line === undefined) {
    return;
  }
  const view = viewForDoc(docId);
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
  // A restored panel whose file is already open (its split sibling mounted
  // first, or the file was reopened) binds to that same document instead of
  // opening a second copy, so a restored split shares one buffer and stays in
  // sync rather than diverging into two independent editors of one file.
  if (params.path) {
    const byPath = documents.findByPath(params.path);
    if (byPath) {
      panelToDoc.set(panelId, byPath.id);
      return byPath;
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
      setActiveEditorDoc(documents.get(docId) ?? null);
      // Refresh the status bar's Ln/Col to the newly focused editor (no
      // selection event fires on a plain tab switch).
      const cursor = cursorOfView(docId);
      if (cursor) {
        setActiveCursor(cursor);
      }
    }
  });
  const removeSub = api.onDidRemovePanel((panel) => {
    const docId = panelToDoc.get(panel.id);
    if (!docId) {
      return;
    }
    panelToDoc.delete(panel.id);
    // Close the document only when its LAST panel is removed: a split shows one
    // document in several panels, and closing one split should not dispose the
    // shared buffer while another view of it is still open.
    const stillOpen = [...panelToDoc.values()].some((id) => id === docId);
    if (!stillOpen) {
      // Remember a file-backed editor so it can be reopened (Ctrl+Shift+T).
      const closed = documents.get(docId);
      if (closed?.path) {
        rememberClosedEditor(closed.path);
      }
      documents.close(docId);
      // Follow the model's new active document (or none) so the Outline updates
      // when the focused editor closes.
      setActiveEditorDoc(documents.active() ?? null);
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

// Updates a document's Dockview tab title to reflect its current dirty state,
// across EVERY panel showing it (a split document has more than one), so the
// dirty bullet clears from all of a file's tabs on save. A no-op when the dock
// is not mounted.
export function refreshTabTitle(docId: string): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const title = tabTitle(docId);
  for (const [panelId, boundDocId] of panelToDoc) {
    if (boundDocId === docId) {
      api.getPanel(panelId)?.api.setTitle(title);
    }
  }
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

// A stack of recently closed file-backed editors, most-recent last, powering
// Reopen Closed Editor. Untitled buffers have no path and are not remembered.
const closedEditorPaths: string[] = [];
const MAX_CLOSED_EDITORS = 20;

// Pushes a closed file's path, skipping a duplicate of the top entry and
// capping the history so it cannot grow without bound.
function rememberClosedEditor(path: string): void {
  if (closedEditorPaths[closedEditorPaths.length - 1] === path) {
    return;
  }
  closedEditorPaths.push(path);
  if (closedEditorPaths.length > MAX_CLOSED_EDITORS) {
    closedEditorPaths.shift();
  }
}

// Reopens the most recently closed file-backed editor. Returns false when the
// history is empty. Bound to Ctrl+Shift+T.
export function reopenClosedEditor(): boolean {
  const path = closedEditorPaths.pop();
  if (path === undefined) {
    return false;
  }
  void openFile(path);
  return true;
}

// Closes every open editor panel across all groups, leaving reserved panels
// (sidebar, agent, terminal) untouched.
export function closeAllEditors(): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  for (const panel of [...api.panels]) {
    if (isEditorPanelId(panel.id)) {
      api.removePanel(panel);
    }
  }
}

// Closes every editor panel except the active one.
export function closeOtherEditors(): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const activeId = api.activePanel?.id;
  for (const panel of [...api.panels]) {
    if (isEditorPanelId(panel.id) && panel.id !== activeId) {
      api.removePanel(panel);
    }
  }
}

// A monotonic suffix keeping split panel ids unique: a split shows the same
// document as its source, so it cannot reuse the `editor:<docId>` id.
let splitSeq = 0;

// Splits the active editor, opening a second view of its document in a new group
// beside the current one (`right`) or below it (`below`). Both views share the
// document, so edits in one mirror into the other (see editor/viewSync.ts) while
// each keeps its own cursor. Returns whether a split was made - false when the
// dock is absent or the active panel is not an editor (nothing to split). This
// is the Split Editor (Ctrl+\) command.
export function splitActiveEditor(direction: "right" | "below"): boolean {
  const api = getDockApi();
  if (!api) {
    return false;
  }
  const active = api.activePanel;
  if (!active || !isEditorPanelId(active.id)) {
    return false;
  }
  const docId = panelToDoc.get(active.id);
  const doc = docId ? documents.get(docId) : undefined;
  if (!doc) {
    return false;
  }
  const panelId = `${EDITOR_PANEL_PREFIX}${doc.id}#${(splitSeq += 1)}`;
  panelToDoc.set(panelId, doc.id);
  const params: EditorPanelParams = {
    languageId: doc.languageId,
    title: doc.title,
    path: doc.path,
  };
  api.addPanel({
    id: panelId,
    component: "editor",
    // Reflect the document's current dirty state so the new split tab matches
    // its sibling immediately (params.title stays the plain name for restore).
    title: tabTitle(doc.id),
    params: { ...params },
    position: { referenceGroup: active.group.id, direction },
  });
  return true;
}

// Opens a fresh untitled document (the "New File" command).
export function newUntitledDocument(): EditorDocument {
  return openDocument();
}
