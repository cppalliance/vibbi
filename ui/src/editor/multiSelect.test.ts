import { describe, expect, it } from "vitest";

import { findOccurrences } from "./multiSelect";

describe("findOccurrences", () => {
  it("returns no ranges for an empty query (the no-selection case)", () => {
    expect(findOccurrences("const x = x + x;", "")).toEqual([]);
  });

  it("returns no ranges when the query never appears", () => {
    expect(findOccurrences("const x = 1;", "yy")).toEqual([]);
  });

  it("returns a single range for one match", () => {
    expect(findOccurrences("let value = 1;", "value")).toEqual([
      { from: 4, to: 9 },
    ]);
  });

  it("returns every occurrence for multiple matches", () => {
    expect(findOccurrences("foo bar foo baz foo", "foo")).toEqual([
      { from: 0, to: 3 },
      { from: 8, to: 11 },
      { from: 16, to: 19 },
    ]);
  });

  it("treats adjacent copies as separate non-overlapping matches", () => {
    expect(findOccurrences("aaaa", "aa")).toEqual([
      { from: 0, to: 2 },
      { from: 2, to: 4 },
    ]);
  });

  it("does not report overlapping matches (advances past each match)", () => {
    expect(findOccurrences("aaa", "aa")).toEqual([{ from: 0, to: 2 }]);
  });

  it("is case-sensitive, matching VS Code's default", () => {
    expect(findOccurrences("Foo foo FOO", "foo")).toEqual([{ from: 4, to: 7 }]);
  });

  it("matches the whole query string, not word boundaries", () => {
    expect(findOccurrences("class className subclass", "class")).toEqual([
      { from: 0, to: 5 },
      { from: 6, to: 11 },
      { from: 19, to: 24 },
    ]);
  });
});
