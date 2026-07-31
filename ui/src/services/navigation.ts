// Editor navigation commands: Go to Line, Go to Symbol in File. Each reuses an
// existing quick surface (input prompt / quick pick) and the editor reveal path,
// so they behave like the rest of the workbench. The parsing is pure and tested;
// the orchestration (prompt, request symbols, reveal) is the only side effect.
import { documentSymbols } from "../editor/lsp/client";
import { flattenSymbols } from "../editor/lsp/outline";
import { activeEditorDoc, revealEditorPosition } from "./editor";
import { notifyInfo } from "./notifications";
import { showQuickInput, showQuickPick } from "./quickOpen";

// Parses a "Go to Line" input of the form `line` or `line:column` (1-based) into
// a position, or null when it is not a positive line number. A column below 1
// (or absent) defaults to 1.
export function parseGoToLine(input: string): { line: number; column: number } | null {
  const match = /^\s*(\d+)(?::(\d+))?\s*$/.exec(input);
  if (!match) {
    return null;
  }
  const lineText = match[1];
  if (lineText === undefined) {
    return null;
  }
  const line = Number(lineText);
  if (line < 1) {
    return null;
  }
  const column = match[2] === undefined ? 1 : Math.max(1, Number(match[2]));
  return { line, column };
}

// Prompts for a line (or line:column) and reveals it in the active editor.
export async function goToLine(): Promise<void> {
  const doc = activeEditorDoc();
  if (!doc) {
    notifyInfo("No active editor");
    return;
  }
  const input = await showQuickInput({
    placeholder: "Go to line, or line:column",
    prompt: "Type a line number",
  });
  if (input === undefined) {
    return;
  }
  const position = parseGoToLine(input);
  if (!position) {
    notifyInfo("Enter a line number (e.g. 42 or 42:8)");
    return;
  }
  revealEditorPosition(doc.id, position.line, position.column);
}

// Shows a quick pick over the active document's symbols (from its language
// server) and reveals the chosen one. Falls back to a notice when the file has
// no server or no symbols.
export async function goToSymbolInFile(): Promise<void> {
  const doc = activeEditorDoc();
  if (!doc) {
    notifyInfo("No active editor");
    return;
  }
  const symbols = await documentSymbols(doc);
  const flat = flattenSymbols(symbols);
  if (flat.length === 0) {
    notifyInfo("No symbols in this file");
    return;
  }
  showQuickPick({
    placeholder: "Go to symbol",
    items: flat.map((entry, index) => ({
      id: String(index),
      label: `${"  ".repeat(entry.depth)}${entry.symbol.name}`,
      description: entry.symbol.detail,
    })),
    onAccept: (item) => {
      const entry = flat[Number(item.id)];
      if (entry) {
        // Symbols are 0-based; reveal is 1-based.
        revealEditorPosition(
          doc.id,
          entry.symbol.selectionLine + 1,
          entry.symbol.selectionCharacter + 1,
        );
      }
    },
  });
}
