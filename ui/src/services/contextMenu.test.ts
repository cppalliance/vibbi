import { describe, expect, it } from "vitest";

import { clampMenuPosition } from "./contextMenu";

const size = { width: 200, height: 120 };
const VW = 1000;
const VH = 800;

describe("clampMenuPosition", () => {
  it("keeps the anchor position when the menu fits", () => {
    expect(clampMenuPosition(100, 100, size, VW, VH)).toEqual({
      left: 100,
      top: 100,
    });
  });

  it("flips above the anchor when it would overflow the bottom", () => {
    // y=760 + height 120 = 880 > 800, so it opens upward: 760 - 120 = 640.
    expect(clampMenuPosition(100, 760, size, VW, VH)).toEqual({
      left: 100,
      top: 640,
    });
  });

  it("shifts left when it would overflow the right edge", () => {
    // x=900 + width 200 = 1100 > 1000, so left = 1000 - 200 - 4 = 796.
    expect(clampMenuPosition(900, 100, size, VW, VH)).toEqual({
      left: 796,
      top: 100,
    });
  });

  it("clamps both axes near the bottom-right corner", () => {
    expect(clampMenuPosition(950, 780, size, VW, VH)).toEqual({
      left: 796,
      top: 660,
    });
  });

  it("clamps to the top margin when the menu cannot fit above or below", () => {
    // Viewport only 100 tall, menu 120 tall: flipping up (30-120<4) fails and
    // there's no room either way, so it clamps to the margin rather than going
    // off-screen.
    expect(clampMenuPosition(100, 30, size, VW, 100)).toEqual({
      left: 100,
      top: 4,
    });
  });
});
