// Multi-view document syncing for split editors. A document can be shown in
// more than one CodeMirror view at once (a split), and all its views must stay
// in lock-step: an edit in one is mirrored into the others so they never
// diverge, while each keeps its own cursor and scroll position. The shared text
// lives in the DocumentStore; this module only keeps the live views per document
// and forwards changes between them.
//
// Loop prevention: a mirrored transaction is tagged with `syncAnnotation`, and
// the mirror step ignores tagged transactions, so a change bounces to the
// siblings exactly once.
import { Annotation } from "@codemirror/state";
import type { EditorView, ViewUpdate } from "@codemirror/view";

// The live views showing each document, keyed by document id. A document with a
// single (unsplit) view has a one-element set.
const viewsByDoc = new Map<string, Set<EditorView>>();

// Marks a transaction as a mirror of another view's change, so the mirror step
// does not forward it again (which would loop between the split views).
const syncAnnotation = Annotation.define<boolean>();

// Registers `view` as showing `docId`. Idempotent per view.
export function registerView(docId: string, view: EditorView): void {
  let views = viewsByDoc.get(docId);
  if (!views) {
    views = new Set();
    viewsByDoc.set(docId, views);
  }
  views.add(view);
}

// Unregisters `view` from `docId`, dropping the document's entry when its last
// view is gone. Returns the number of views still showing the document.
export function unregisterView(docId: string, view: EditorView): number {
  const views = viewsByDoc.get(docId);
  if (!views) {
    return 0;
  }
  views.delete(view);
  if (views.size === 0) {
    viewsByDoc.delete(docId);
    return 0;
  }
  return views.size;
}

// A live view showing `docId` (the first registered), or undefined when none
// is mounted. Used to reveal a position when jumping to a search result.
export function viewForDoc(docId: string): EditorView | undefined {
  const views = viewsByDoc.get(docId);
  if (!views) {
    return undefined;
  }
  for (const view of views) {
    return view;
  }
  return undefined;
}

// How many views currently show `docId`.
export function viewCount(docId: string): number {
  return viewsByDoc.get(docId)?.size ?? 0;
}

// The document id showing in `view`, or undefined when the view is not
// registered. The reverse of the per-document view sets, used to resolve a
// view's language for a request that has only the view in hand.
export function docIdForView(view: EditorView): string | undefined {
  for (const [docId, views] of viewsByDoc) {
    if (views.has(view)) {
      return docId;
    }
  }
  return undefined;
}

// Every live editor view across all documents. Used to apply a global editor
// setting change (e.g. word wrap) to every open editor at once.
export function allViews(): EditorView[] {
  const views: EditorView[] = [];
  for (const set of viewsByDoc.values()) {
    for (const view of set) {
      views.push(view);
    }
  }
  return views;
}

// Mirrors a view's document change into the other views of the same document.
// A no-op for a non-doc change, an already-mirrored transaction, or a document
// with only one view. The mirrored dispatch carries only the change set, so each
// sibling maps its own selection through it and keeps its cursor in place.
export function mirrorDocChange(docId: string, update: ViewUpdate): void {
  if (!update.docChanged) {
    return;
  }
  if (update.transactions.some((tr) => tr.annotation(syncAnnotation))) {
    return;
  }
  const views = viewsByDoc.get(docId);
  if (!views || views.size < 2) {
    return;
  }
  for (const view of views) {
    if (view !== update.view) {
      view.dispatch({
        changes: update.changes,
        annotations: syncAnnotation.of(true),
      });
    }
  }
}
