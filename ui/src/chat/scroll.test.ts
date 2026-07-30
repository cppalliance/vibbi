import { describe, expect, it } from "vitest";

import { isAtBottom, shouldFollow } from "./scroll";

describe("isAtBottom", () => {
  it("is true when scrolled exactly to the bottom", () => {
    // scrollTop 800 + clientHeight 200 == scrollHeight 1000: gap 0.
    expect(isAtBottom(800, 1000, 200, 4)).toBe(true);
  });

  it("is true when the gap is within the threshold", () => {
    // gap 3, threshold 4.
    expect(isAtBottom(797, 1000, 200, 4)).toBe(true);
  });

  it("treats a gap exactly equal to the threshold as at the bottom", () => {
    // gap 4, threshold 4.
    expect(isAtBottom(796, 1000, 200, 4)).toBe(true);
  });

  it("is false when scrolled up beyond the threshold", () => {
    // gap 100, threshold 4.
    expect(isAtBottom(700, 1000, 200, 4)).toBe(false);
  });

  it("is at the bottom when the content fits without scrolling", () => {
    // scrollHeight == clientHeight, scrollTop 0: gap 0.
    expect(isAtBottom(0, 200, 200, 4)).toBe(true);
  });
});

describe("shouldFollow", () => {
  it("follows when attached and at the bottom", () => {
    expect(shouldFollow(true, false)).toBe(true);
  });

  it("does not follow after the user detaches by scrolling up", () => {
    expect(shouldFollow(false, true)).toBe(false);
  });

  it("does not follow while detached even if a late read reports at bottom", () => {
    expect(shouldFollow(true, true)).toBe(false);
  });

  it("reattaches and follows once the user returns to the bottom", () => {
    expect(shouldFollow(true, false)).toBe(true);
  });
});
