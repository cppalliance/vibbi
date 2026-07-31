// The diff Dockview panel: a side-by-side view of a file's committed (HEAD)
// contents against its current working-tree contents, using @codemirror/merge's
// MergeView. Opened from the Source Control view. Like the other panels it is
// plain DOM (Dockview drives content imperatively), and it fetches its own
// content from the path in its params, so it is restore-safe: on a reload it
// re-reads HEAD and disk rather than relying on persisted text.
//
// Both sides are read-only this milestone (a diff viewer, not a merge editor);
// editing/staging is a later Source Control slice.
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import { MergeView } from "@codemirror/merge";
import { EditorState, type Extension } from "@codemirror/state";
import { EditorView, lineNumbers } from "@codemirror/view";

import { detectLanguageId } from "../editor/language";
import { languageExtension } from "../editor/languageSupport";
import { darkTheme } from "../editor/theme";
import { readFile } from "../services/fs";
import { gitHeadFile } from "../services/git";

// The extensions each side of the diff uses: line numbers, the shared dark
// theme, the file's language highlighting, and read-only (a diff viewer).
function sideExtensions(path: string): Extension[] {
  const extensions: Extension[] = [
    lineNumbers(),
    EditorView.editable.of(false),
    EditorState.readOnly.of(true),
    EditorView.lineWrapping,
    darkTheme,
  ];
  const language = languageExtension(detectLanguageId(path));
  if (language) {
    extensions.push(language);
  }
  return extensions;
}

// Reads the panel's target path from its params (empty when absent).
function readPath(params: GroupPanelPartInitParameters): string {
  const raw = params.params?.["path"];
  return typeof raw === "string" ? raw : "";
}

class DiffPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private merge: MergeView | null = null;
  private disposed = false;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-diff-panel";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    void this.load(readPath(params));
  }

  // Fetches the HEAD (before) and working-tree (after) contents and builds the
  // side-by-side view. A missing HEAD (untracked/new) diffs against empty; a
  // missing working file (deleted) diffs against empty on the right.
  private async load(path: string): Promise<void> {
    if (!path) {
      return;
    }
    const [head, current] = await Promise.all([
      gitHeadFile(path),
      readFile(path).catch(() => ""),
    ]);
    if (this.disposed) {
      return;
    }
    this.merge = new MergeView({
      a: { doc: head ?? "", extensions: sideExtensions(path) },
      b: { doc: current, extensions: sideExtensions(path) },
      parent: this.root,
    });
  }

  dispose(): void {
    this.disposed = true;
    this.merge?.destroy();
    this.merge = null;
  }
}

// Factory for the "diff" Dockview component.
export function createDiffPanel(): IContentRenderer {
  return new DiffPanel();
}
