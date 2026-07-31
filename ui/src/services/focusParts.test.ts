import { describe, expect, it } from "vitest";

import { nextAvailableIndex } from "./focusParts";

describe("nextAvailableIndex", () => {
  const all = [true, true, true, true];

  it("advances to the next part and wraps", () => {
    expect(nextAvailableIndex(0, all, 1)).toBe(1);
    expect(nextAvailableIndex(3, all, 1)).toBe(0);
  });

  it("steps backward and wraps", () => {
    expect(nextAvailableIndex(0, all, -1)).toBe(3);
    expect(nextAvailableIndex(2, all, -1)).toBe(1);
  });

  it("skips unavailable parts", () => {
    // Parts 1 and 2 unavailable: from 0, next available forward is 3.
    expect(nextAvailableIndex(0, [true, false, false, true], 1)).toBe(3);
    // Backward from 3 skips to 0.
    expect(nextAvailableIndex(3, [true, false, false, true], -1)).toBe(0);
  });

  it("finds the only available part from an unset start", () => {
    expect(nextAvailableIndex(-1, [false, true, false, false], 1)).toBe(1);
  });

  it("returns null when no part is available", () => {
    expect(nextAvailableIndex(0, [false, false], 1)).toBeNull();
    expect(nextAvailableIndex(0, [], 1)).toBeNull();
  });

  it("returns the same part when it is the only available one", () => {
    expect(nextAvailableIndex(2, [false, false, true, false], 1)).toBe(2);
  });
});
