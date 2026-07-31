import { describe, expect, it } from "vitest";

import { normalizeDocumentSymbols } from "./lsp/outline";
import { stickyHeaders } from "./stickyScroll";

// A class Foo (lines 0-30) containing a method bar (lines 5-25).
const tree = normalizeDocumentSymbols([
  {
    name: "Foo",
    kind: 5,
    range: { start: { line: 0, character: 0 }, end: { line: 30, character: 1 } },
    selectionRange: { start: { line: 0, character: 6 }, end: { line: 0, character: 9 } },
    children: [
      {
        name: "bar",
        kind: 6,
        range: { start: { line: 5, character: 2 }, end: { line: 25, character: 3 } },
        selectionRange: { start: { line: 5, character: 7 }, end: { line: 5, character: 10 } },
      },
    ],
  },
]);

describe("stickyHeaders", () => {
  it("pins both scopes when scrolled inside the inner one, past both headers", () => {
    expect(stickyHeaders(tree, 10).map((s) => s.name)).toEqual(["Foo", "bar"]);
  });

  it("pins only the outer scope when the inner header is still on screen", () => {
    // Top line 5 is the inner method's own header, so it is not pinned; the outer
    // class header (line 0) is above the viewport and is pinned.
    expect(stickyHeaders(tree, 5).map((s) => s.name)).toEqual(["Foo"]);
  });

  it("pins nothing when at the very top (no header scrolled off)", () => {
    expect(stickyHeaders(tree, 0)).toEqual([]);
  });

  it("pins nothing when the viewport top is outside every scope", () => {
    expect(stickyHeaders(tree, 40)).toEqual([]);
  });
});
