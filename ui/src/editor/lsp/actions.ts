// LSP editor actions surfaced to the command palette and menus. The
// @codemirror/lsp-client package binds these to keys inside a focused editor
// (F2, Shift-Alt-F, F12, Shift-F12); these wrappers run the same CodeMirror
// commands against the active editor from outside it, so they are discoverable
// in the palette too. Each returns whether it ran (false when no editor is
// focused or the command declined), so the caller can notify.
import {
  findReferences,
  formatDocument,
  jumpToDefinition,
  renameSymbol,
} from "@codemirror/lsp-client";
import type { Command } from "@codemirror/view";

import { activeEditorView } from "../../services/editor";

// Focuses the active editor and runs `command` against it, or returns false when
// no editor view is mounted.
function runInActiveEditor(command: Command): boolean {
  const view = activeEditorView();
  if (!view) {
    return false;
  }
  view.focus();
  return command(view);
}

// Prompts to rename the symbol at the cursor and applies the server's rename.
export function renameSymbolAction(): boolean {
  return runInActiveEditor(renameSymbol);
}

// Reformats the active document via the language server.
export function formatDocumentAction(): boolean {
  return runInActiveEditor(formatDocument);
}

// Jumps to the definition of the symbol at the cursor.
export function goToDefinitionAction(): boolean {
  return runInActiveEditor(jumpToDefinition);
}

// Lists references to the symbol at the cursor in a panel.
export function findReferencesAction(): boolean {
  return runInActiveEditor(findReferences);
}
