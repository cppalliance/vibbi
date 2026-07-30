import { describe, expect, it } from "vitest";

import { rulerOffsets } from "./rulers";

// These exercise the PURE column-to-pixel maths only: given ruler columns, a
// character width, and an optional content inset (gutter + padding), it returns
// the pixel x-offset of each ruler line. The absolute-positioned DOM lines and
// their geometry measurement are runtime-visual concerns verified elsewhere;
// here we pin the arithmetic that places them.

describe("rulerOffsets", () => {
  it("maps each column to baseOffset + column * charWidth", () => {
    expect(rulerOffsets([80, 100], 8)).toEqual([640, 800]);
  });

  it("adds the gutter/padding base offset to every column", () => {
    expect(rulerOffsets([80, 100], 8, 40)).toEqual([680, 840]);
  });

  it("returns no offsets for an empty column list (nothing renders)", () => {
    expect(rulerOffsets([], 8)).toEqual([]);
    expect(rulerOffsets([], 8, 40)).toEqual([]);
  });

  it("places column 0 exactly on the base offset", () => {
    expect(rulerOffsets([0], 8)).toEqual([0]);
    expect(rulerOffsets([0], 8, 40)).toEqual([40]);
  });

  it("scales large columns linearly", () => {
    expect(rulerOffsets([1000], 7.5, 12)).toEqual([7512]);
  });

  it("handles fractional character widths without rounding", () => {
    expect(rulerOffsets([4], 7.2)).toEqual([28.8]);
  });

  it("preserves column order in the returned offsets", () => {
    expect(rulerOffsets([100, 40, 80], 10)).toEqual([1000, 400, 800]);
  });
});
