import { describe, expect, it } from "vitest";

import { fuzzyFilter, fuzzyMatch } from "./fuzzy";

describe("fuzzyMatch", () => {
  it("matches an empty query with a zero score", () => {
    const result = fuzzyMatch("", "anything");
    expect(result.matched).toBe(true);
    expect(result.score).toBe(0);
  });

  it("matches a non-contiguous subsequence in order", () => {
    const result = fuzzyMatch("tsb", "Toggle Side Bar");
    expect(result.matched).toBe(true);
    expect(result.positions.length).toBe(3);
  });

  it("rejects characters that are out of order", () => {
    expect(fuzzyMatch("bar", "rab").matched).toBe(false);
  });

  it("rejects a query with characters absent from the target", () => {
    expect(fuzzyMatch("xyz", "command").matched).toBe(false);
  });

  it("is case-insensitive", () => {
    expect(fuzzyMatch("RESET", "reset layout").matched).toBe(true);
  });

  it("scores a contiguous run above a gapped one at equal boundaries", () => {
    // Both match "abcd" as a subsequence with no word boundaries; the
    // contiguous target should win purely on its adjacency bonus.
    const contiguous = fuzzyMatch("abcd", "abcd");
    const gapped = fuzzyMatch("abcd", "axbxcxdx");
    expect(contiguous.matched).toBe(true);
    expect(gapped.matched).toBe(true);
    expect(contiguous.score).toBeGreaterThan(gapped.score);
  });

  it("rewards word-boundary matches", () => {
    const boundary = fuzzyMatch("tsb", "Toggle Side Bar");
    const buried = fuzzyMatch("tsb", "atsb");
    expect(boundary.score).toBeGreaterThan(buried.score);
  });
});

describe("fuzzyFilter", () => {
  const items = [
    { name: "Toggle Primary Side Bar" },
    { name: "Reset Layout" },
    { name: "Focus Terminal Panel" },
  ];
  const key = (i: { name: string }) => i.name;

  it("returns every item unchanged for an empty query", () => {
    expect(fuzzyFilter(items, "", key)).toEqual(items);
  });

  it("returns every item unchanged for a whitespace query", () => {
    expect(fuzzyFilter(items, "   ", key)).toEqual(items);
  });

  it("keeps only matching items", () => {
    // "ftp" is the acronym of only "Focus Terminal Panel".
    const result = fuzzyFilter(items, "ftp", key);
    expect(result).toHaveLength(1);
    expect(result[0]?.name).toBe("Focus Terminal Panel");
  });

  it("ranks the better match first", () => {
    const result = fuzzyFilter(items, "reset", key);
    expect(result[0]?.name).toBe("Reset Layout");
  });

  it("returns an empty array when nothing matches", () => {
    expect(fuzzyFilter(items, "zzzz", key)).toHaveLength(0);
  });

  it("does not mutate the input array", () => {
    const copy = items.slice();
    fuzzyFilter(items, "side", key);
    expect(items).toEqual(copy);
  });
});
