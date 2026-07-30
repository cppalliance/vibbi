import { describe, expect, it } from "vitest";

import {
  computeBracketDepths,
  extractBracketTokens,
  netUnclosedDepth,
  type BracketDepth,
} from "./rainbowBrackets";

// These exercise the PURE depth model only: it takes a string (or token list)
// and returns each bracket's nesting depth, with no DOM or `EditorView`. The
// colour cycle and decoration wiring are runtime-visual concerns verified
// elsewhere; here we pin the maths that drives them.

// Helper: the depth of every bracket, in document order.
function depths(input: string): number[] {
  return computeBracketDepths(input).map((bracket) => bracket.depth);
}

// Helper: the characters flagged as unexpected (unmatched), in order.
function unexpectedChars(input: string): string[] {
  return computeBracketDepths(input)
    .filter((bracket) => bracket.unexpected)
    .map((bracket) => bracket.char);
}

describe("extractBracketTokens", () => {
  it("keeps only bracket characters and records their positions", () => {
    expect(extractBracketTokens("a(b)c")).toEqual([
      { pos: 1, char: "(" },
      { pos: 3, char: ")" },
    ]);
  });

  it("ignores every non-bracket character", () => {
    expect(extractBracketTokens("const x = 1;")).toEqual([]);
  });

  it("offsets positions by baseOffset for slice scanning", () => {
    expect(extractBracketTokens("()", 10)).toEqual([
      { pos: 10, char: "(" },
      { pos: 11, char: ")" },
    ]);
  });
});

describe("computeBracketDepths", () => {
  it("assigns increasing then matching depths for balanced nesting", () => {
    expect(depths("((()))")).toEqual([0, 1, 2, 2, 1, 0]);
    expect(unexpectedChars("((()))")).toEqual([]);
  });

  it("nests across bracket kinds by position, not type", () => {
    expect(depths("[{()}]")).toEqual([0, 1, 2, 2, 1, 0]);
    expect(unexpectedChars("[{()}]")).toEqual([]);
  });

  it("nests three kinds together", () => {
    expect(depths("({[]})")).toEqual([0, 1, 2, 2, 1, 0]);
    expect(unexpectedChars("({[]})")).toEqual([]);
  });

  it("flags a stray closing bracket as unexpected", () => {
    const result = computeBracketDepths("())");
    expect(result.map((bracket) => bracket.depth)).toEqual([0, 0, 0]);
    expect(
      result.map((bracket) => bracket.unexpected),
    ).toEqual([false, false, true]);
    expect(result[2]?.char).toBe(")");
    expect(result[2]?.pos).toBe(2);
  });

  it("colours unclosed opening brackets by depth without flagging them", () => {
    expect(depths("((")).toEqual([0, 1]);
    expect(unexpectedChars("((")).toEqual([]);
  });

  it("flags a closer whose kind does not match the innermost opener", () => {
    const result = computeBracketDepths("[)");
    expect(result[0]).toEqual<BracketDepth>({
      pos: 0,
      char: "[",
      depth: 0,
      unexpected: false,
    });
    expect(result[1]?.unexpected).toBe(true);
  });

  it("ignores non-bracket characters between brackets", () => {
    expect(depths("if (a[i]) { go(); }")).toEqual([0, 1, 1, 0, 0, 1, 1, 0]);
    expect(unexpectedChars("if (a[i]) { go(); }")).toEqual([]);
  });

  it("seeds depth from initialDepth for slice scanning", () => {
    // A visible slice that opens two levels below already-open brackets.
    expect(computeBracketDepths("()", 2).map((bracket) => bracket.depth)).toEqual(
      [2, 2],
    );
    // A slice that only closes brackets opened above it walks the seed back
    // down without flagging them unexpected.
    const closing = computeBracketDepths("))", 2);
    expect(closing.map((bracket) => bracket.depth)).toEqual([1, 0]);
    expect(closing.every((bracket) => !bracket.unexpected)).toBe(true);
  });
});

// `netUnclosedDepth` is the counting the ViewPlugin uses to seed a visible
// range that begins inside nested code. It must agree with `computeBracketDepths`
// (the render's counting) so a viewport starting mid-document colours brackets
// with the exact depths a full-document scan would produce.
describe("netUnclosedDepth", () => {
  it("counts brackets still open before an offset", () => {
    const doc = "((a) + (b[c]))";
    expect(netUnclosedDepth(doc.slice(0, 0))).toBe(0);
    expect(netUnclosedDepth(doc.slice(0, 2))).toBe(2); // after "(("
    expect(netUnclosedDepth(doc.slice(0, 7))).toBe(1); // before the 2nd group
    expect(netUnclosedDepth(doc.slice(0, 9))).toBe(2); // before "["
    expect(netUnclosedDepth(doc.slice(0, 13))).toBe(1); // before the final ")"
  });

  it("ignores stray and mismatched closers, matching the render", () => {
    expect(netUnclosedDepth("())(")).toBe(1);
    expect(netUnclosedDepth("[)")).toBe(1);
    expect(netUnclosedDepth(")))")).toBe(0);
  });

  it("seeds a mid-document slice to the full-document depths at every offset", () => {
    const doc = "((a) + (b[c]))";
    const full = computeBracketDepths(doc);
    for (let offset = 0; offset <= doc.length; offset += 1) {
      const seed = netUnclosedDepth(doc.slice(0, offset));
      const sliceTokens = extractBracketTokens(doc.slice(offset), offset);
      const sliced = computeBracketDepths(sliceTokens, seed);
      for (const bracket of sliced) {
        const fullBracket = full.find((entry) => entry.pos === bracket.pos);
        expect(fullBracket).toBeDefined();
        expect(bracket.depth).toBe(fullBracket?.depth);
        expect(bracket.unexpected).toBe(fullBracket?.unexpected);
      }
    }
  });
});
