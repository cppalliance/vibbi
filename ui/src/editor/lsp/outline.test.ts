import { describe, expect, it } from "vitest";

import { normalizeDocumentSymbols, symbolKindIcon } from "./outline";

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
        line: 10,
        character: 7,
        children: [
          { name: "bar", detail: "", kind: 6, line: 12, character: 8, children: [] },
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
      { name: "helper", detail: "", kind: 12, line: 3, character: 0, children: [] },
    ]);
  });

  it("returns an empty tree for null or a non-array (server has no symbols)", () => {
    expect(normalizeDocumentSymbols(null)).toEqual([]);
    expect(normalizeDocumentSymbols(undefined)).toEqual([]);
    expect(normalizeDocumentSymbols({})).toEqual([]);
  });

  it("skips entries missing a name or a position", () => {
    const response = [
      { kind: 5, range: { start: { line: 1, character: 0 } } },
      { name: "noPosition", kind: 5 },
      { name: "ok", kind: 5, range: { start: { line: 2, character: 0 } } },
    ];
    expect(normalizeDocumentSymbols(response)).toEqual([
      { name: "ok", detail: "", kind: 5, line: 2, character: 0, children: [] },
    ]);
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
