// Editor command wrappers surfaced to the command palette and menus. The keys
// themselves are already bound inside the editor by CodeMirror's defaultKeymap
// (Ctrl+/, Ctrl+Shift+K, Alt+Up/Down, ...); these wrappers run the same commands
// against the active editor from outside it, so they are discoverable and
// runnable from the palette. No global keybindings are added, so there is no
// collision with the editor's own keymap.
import {
  copyLineDown,
  copyLineUp,
  deleteLine,
  indentLess,
  indentMore,
  moveLineDown,
  moveLineUp,
  toggleBlockComment,
  toggleComment,
} from "@codemirror/commands";
import { openSearchPanel } from "@codemirror/search";
import type { EditorView } from "@codemirror/view";

import { activeEditorView } from "../services/editor";

// Focuses the active editor and runs `command` against it; false when none.
function run(command: (view: EditorView) => boolean): boolean {
  const view = activeEditorView();
  if (!view) {
    return false;
  }
  view.focus();
  return command(view);
}

export const toggleLineComment = (): boolean => run(toggleComment);
export const toggleBlockCommentAction = (): boolean => run(toggleBlockComment);
export const editorMoveLineUp = (): boolean => run(moveLineUp);
export const editorMoveLineDown = (): boolean => run(moveLineDown);
export const editorCopyLineUp = (): boolean => run(copyLineUp);
export const editorCopyLineDown = (): boolean => run(copyLineDown);
export const editorDeleteLine = (): boolean => run(deleteLine);
export const editorIndentMore = (): boolean => run(indentMore);
export const editorIndentLess = (): boolean => run(indentLess);

// Find and Replace both open CodeMirror's search panel, which always shows the
// replace row, so they share one command. Find keeps the editor's own Ctrl+F
// (display-only, unregistered) while Replace binds Ctrl+H (no editor keymap
// uses it, so there is no double-fire).
export const openEditorFind = (): boolean => run(openSearchPanel);
export const openEditorReplace = (): boolean => run(openSearchPanel);
