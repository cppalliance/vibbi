// Normalizes a language server's `textDocument/documentSymbol` response into the
// editor's own outline tree, and maps LSP symbol kinds to Codicon glyphs. The
// server may answer with either the hierarchical `DocumentSymbol[]` (rust-
// analyzer, typescript-language-server) or the flat legacy `SymbolInformation[]`,
// so this reads both shapes defensively from `unknown` - the response crosses a
// process boundary and is not trusted to match a type. Pure (no DOM, no IPC), so
// the parsing and the kind map are unit testable.

// A symbol's full 0-based source range, used to decide which symbol the cursor
// is inside (for breadcrumbs).
export interface SymbolRange {
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
}

// One node in the outline tree: a symbol with its jump target (the name's 0-based
// position), its full source range, and any nested symbols.
export interface OutlineSymbol {
  readonly name: string;
  readonly detail: string;
  readonly kind: number;
  // The name position, where a jump/reveal lands.
  readonly selectionLine: number;
  readonly selectionCharacter: number;
  // The full span of the symbol, for cursor-containment tests.
  readonly range: SymbolRange;
  readonly children: readonly OutlineSymbol[];
}

// Reads a `{ line, character }` position from an unknown value, or null.
function readPosition(value: unknown): { line: number; character: number } | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const { line } = record;
  const character = record["character"];
  if (typeof line !== "number" || typeof character !== "number") {
    return null;
  }
  return { line, character };
}

// Reads a full `{ start, end }` range from an unknown value, or null.
function readRange(value: unknown): SymbolRange | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const start = readPosition(record["start"]);
  const end = readPosition(record["end"]);
  if (!start || !end) {
    return null;
  }
  return {
    startLine: start.line,
    startCharacter: start.character,
    endLine: end.line,
    endCharacter: end.character,
  };
}

// The full source range of a symbol: a `DocumentSymbol` uses its `range` (the
// whole span, not `selectionRange`, which is only the name); a
// `SymbolInformation` uses its `location.range`. Returns null when none is
// present (the symbol is then skipped, since containment needs a range).
function readSymbolRange(record: Record<string, unknown>): SymbolRange | null {
  const fromRange = readRange(record["range"]);
  if (fromRange) {
    return fromRange;
  }
  const location = record["location"];
  if (typeof location === "object" && location !== null) {
    const fromLocation = readRange((location as Record<string, unknown>)["range"]);
    if (fromLocation) {
      return fromLocation;
    }
  }
  return readRange(record["selectionRange"]);
}

// The jump target (name position) for a symbol: a `DocumentSymbol`'s
// `selectionRange.start`, falling back to the full range's start.
function readSelectionStart(
  record: Record<string, unknown>,
  range: SymbolRange,
): { line: number; character: number } {
  const selection = record["selectionRange"];
  if (typeof selection === "object" && selection !== null) {
    const start = readPosition((selection as Record<string, unknown>)["start"]);
    if (start) {
      return start;
    }
  }
  return { line: range.startLine, character: range.startCharacter };
}

// The deepest symbol nesting kept. Real symbol trees are shallow; this only
// bounds recursion against a pathologically deep response crossing the process
// boundary, so a bad server cannot overflow the stack. Symbols past this depth
// are dropped (their ancestors still render).
const MAX_SYMBOL_DEPTH = 64;

// Normalizes one raw symbol (either shape) into an `OutlineSymbol`, or null when
// it lacks a name or a usable position. `depth` bounds the child recursion.
function normalizeSymbol(item: unknown, depth: number): OutlineSymbol | null {
  if (typeof item !== "object" || item === null) {
    return null;
  }
  const record = item as Record<string, unknown>;
  const { name } = record;
  if (typeof name !== "string") {
    return null;
  }
  const range = readSymbolRange(record);
  if (!range) {
    return null;
  }
  const selection = readSelectionStart(record, range);
  const kind = typeof record["kind"] === "number" ? record["kind"] : 0;
  const detail = typeof record["detail"] === "string" ? record["detail"] : "";
  return {
    name,
    detail,
    kind,
    selectionLine: selection.line,
    selectionCharacter: selection.character,
    range,
    children:
      depth < MAX_SYMBOL_DEPTH ? normalizeAtDepth(record["children"], depth + 1) : [],
  };
}

// Normalizes a list of raw symbols at a given nesting `depth`.
function normalizeAtDepth(result: unknown, depth: number): OutlineSymbol[] {
  if (!Array.isArray(result)) {
    return [];
  }
  const symbols: OutlineSymbol[] = [];
  for (const item of result) {
    const symbol = normalizeSymbol(item, depth);
    if (symbol) {
      symbols.push(symbol);
    }
  }
  return symbols;
}

// Normalizes a `textDocument/documentSymbol` response (of either shape) into the
// outline tree. A non-array (including the `null` a server sends when it has no
// symbols) yields an empty tree. Recursion is depth-bounded (see
// `MAX_SYMBOL_DEPTH`) so a pathologically deep response cannot overflow.
export function normalizeDocumentSymbols(result: unknown): OutlineSymbol[] {
  return normalizeAtDepth(result, 0);
}

// LSP `SymbolKind` (1-based) to the Codicon symbol glyph class VS Code/Cursor
// use in the outline. An unknown kind falls back to the generic field glyph.
const SYMBOL_KIND_ICONS: Readonly<Record<number, string>> = {
  1: "symbol-file",
  2: "symbol-module",
  3: "symbol-namespace",
  4: "symbol-package",
  5: "symbol-class",
  6: "symbol-method",
  7: "symbol-property",
  8: "symbol-field",
  9: "symbol-constructor",
  10: "symbol-enum",
  11: "symbol-interface",
  12: "symbol-function",
  13: "symbol-variable",
  14: "symbol-constant",
  15: "symbol-string",
  16: "symbol-numeric",
  17: "symbol-boolean",
  18: "symbol-array",
  19: "symbol-object",
  20: "symbol-key",
  21: "symbol-null",
  22: "symbol-enum-member",
  23: "symbol-struct",
  24: "symbol-event",
  25: "symbol-operator",
  26: "symbol-type-parameter",
};

// The Codicon class (without the `codicon-` prefix) for an LSP symbol kind.
export function symbolKindIcon(kind: number): string {
  return SYMBOL_KIND_ICONS[kind] ?? "symbol-field";
}

// Flattens the symbol tree into a depth-tagged list in document order, for a
// "Go to Symbol in File" quick pick (which is a flat, filterable list). Depth
// lets the caller indent nested symbols.
export function flattenSymbols(
  symbols: readonly OutlineSymbol[],
  depth = 0,
): { readonly symbol: OutlineSymbol; readonly depth: number }[] {
  const flat: { symbol: OutlineSymbol; depth: number }[] = [];
  for (const symbol of symbols) {
    flat.push({ symbol, depth });
    flat.push(...flattenSymbols(symbol.children, depth + 1));
  }
  return flat;
}

// Whether a 0-based (`line`, `character`) falls within `range` (inclusive).
function positionInRange(line: number, character: number, range: SymbolRange): boolean {
  const afterStart =
    line > range.startLine ||
    (line === range.startLine && character >= range.startCharacter);
  const beforeEnd =
    line < range.endLine || (line === range.endLine && character <= range.endCharacter);
  return afterStart && beforeEnd;
}

// The chain of symbols from outermost to innermost whose ranges contain the
// 0-based (`line`, `character`) - the breadcrumb path at the cursor. Returns an
// empty array when the position is inside no symbol. At each level the first
// containing sibling wins (symbol ranges do not overlap within a parent).
export function symbolPathAtPosition(
  symbols: readonly OutlineSymbol[],
  line: number,
  character: number,
): OutlineSymbol[] {
  for (const symbol of symbols) {
    if (positionInRange(line, character, symbol.range)) {
      return [symbol, ...symbolPathAtPosition(symbol.children, line, character)];
    }
  }
  return [];
}
