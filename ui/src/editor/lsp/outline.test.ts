import { describe, expect, it } from "vitest";

import {
  flattenSymbols,
  normalizeDocumentSymbols,
  symbolKindIcon,
  symbolPathAtPosition,
} from "./outline";

describe("normalizeDocumentSymbols", () => {
  it("normalizes hierarchical DocumentSymbols with children, preferring selectionRange", () => {
    const response = [
      {
        name: "Foo",
        kind: 5,
        detail: "struct",
        range: { start: { line: 10, character: 0 }, end: { line: 20, character: 1 } },
        selectionRange: { start: { line: 10, character: 7 }, end: { line: 10, character: 10 } },
        children: [
          {
            name: "bar",
            kind: 6,
            range: { start: { line: 12, character: 4 }, end: { line: 14, character: 5 } },
            selectionRange: { start: { line: 12, character: 8 }, end: { line: 12, character: 11 } },
          },
        ],
      },
    ];
    const result = normalizeDocumentSymbols(response);
    expect(result).toEqual([
      {
        name: "Foo",
        detail: "struct",
        kind: 5,
        selectionLine: 10,
        selectionCharacter: 7,
        range: { startLine: 10, startCharacter: 0, endLine: 20, endCharacter: 1 },
        children: [
          {
            name: "bar",
            detail: "",
            kind: 6,
            selectionLine: 12,
            selectionCharacter: 8,
            range: { startLine: 12, startCharacter: 4, endLine: 14, endCharacter: 5 },
            children: [],
          },
        ],
      },
    ]);
  });

  it("normalizes flat SymbolInformation using location.range", () => {
    const response = [
      {
        name: "helper",
        kind: 12,
        location: {
          uri: "file:///a.ts",
          range: { start: { line: 3, character: 0 }, end: { line: 5, character: 1 } },
        },
      },
    ];
    expect(normalizeDocumentSymbols(response)).toEqual([
      {
        name: "helper",
        detail: "",
        kind: 12,
        selectionLine: 3,
        selectionCharacter: 0,
        range: { startLine: 3, startCharacter: 0, endLine: 5, endCharacter: 1 },
        children: [],
      },
    ]);
  });

  it("returns an empty tree for null or a non-array (server has no symbols)", () => {
    expect(normalizeDocumentSymbols(null)).toEqual([]);
    expect(normalizeDocumentSymbols(undefined)).toEqual([]);
    expect(normalizeDocumentSymbols({})).toEqual([]);
  });

  it("skips entries missing a name or a range", () => {
    const response = [
      { kind: 5, range: { start: { line: 1, character: 0 }, end: { line: 1, character: 3 } } },
      { name: "noRange", kind: 5 },
      { name: "ok", kind: 5, range: { start: { line: 2, character: 0 }, end: { line: 4, character: 1 } } },
    ];
    expect(normalizeDocumentSymbols(response)).toEqual([
      {
        name: "ok",
        detail: "",
        kind: 5,
        selectionLine: 2,
        selectionCharacter: 0,
        range: { startLine: 2, startCharacter: 0, endLine: 4, endCharacter: 1 },
        children: [],
      },
    ]);
  });
});

describe("symbolPathAtPosition", () => {
  const tree = normalizeDocumentSymbols([
    {
      name: "Foo",
      kind: 5,
      range: { start: { line: 0, character: 0 }, end: { line: 20, character: 1 } },
      selectionRange: { start: { line: 0, character: 6 }, end: { line: 0, character: 9 } },
      children: [
        {
          name: "bar",
          kind: 6,
          range: { start: { line: 5, character: 2 }, end: { line: 9, character: 3 } },
          selectionRange: { start: { line: 5, character: 7 }, end: { line: 5, character: 10 } },
        },
      ],
    },
  ]);

  it("returns the outer-to-inner chain of symbols containing the position", () => {
    expect(symbolPathAtPosition(tree, 6, 0).map((s) => s.name)).toEqual(["Foo", "bar"]);
  });

  it("returns only the outer symbol when inside it but outside its children", () => {
    expect(symbolPathAtPosition(tree, 2, 0).map((s) => s.name)).toEqual(["Foo"]);
  });

  it("returns an empty path when the position is inside no symbol", () => {
    expect(symbolPathAtPosition(tree, 50, 0)).toEqual([]);
  });
});

describe("flattenSymbols", () => {
  const flatTree = normalizeDocumentSymbols([
    {
      name: "Foo",
      kind: 5,
      range: { start: { line: 0, character: 0 }, end: { line: 20, character: 1 } },
      selectionRange: { start: { line: 0, character: 6 }, end: { line: 0, character: 9 } },
      children: [
        {
          name: "bar",
          kind: 6,
          range: { start: { line: 5, character: 2 }, end: { line: 9, character: 3 } },
          selectionRange: { start: { line: 5, character: 7 }, end: { line: 5, character: 10 } },
        },
      ],
    },
  ]);

  it("flattens the tree in document order with depth tags", () => {
    expect(
      flattenSymbols(flatTree).map((entry) => `${entry.depth}:${entry.symbol.name}`),
    ).toEqual(["0:Foo", "1:bar"]);
  });

  it("is empty for no symbols", () => {
    expect(flattenSymbols([])).toEqual([]);
  });
});

describe("symbolKindIcon", () => {
  it("maps known kinds to their Codicon symbol class", () => {
    expect(symbolKindIcon(5)).toBe("symbol-class");
    expect(symbolKindIcon(12)).toBe("symbol-function");
    expect(symbolKindIcon(6)).toBe("symbol-method");
  });

  it("falls back to a generic glyph for an unknown kind", () => {
    expect(symbolKindIcon(999)).toBe("symbol-field");
    expect(symbolKindIcon(0)).toBe("symbol-field");
  });
});
