import { describe, expect, it } from "vitest";

import { scaleRect } from "./bounds";

describe("scaleRect", () => {
  it("is an identity at 100% zoom", () => {
    expect(scaleRect(300, 80, 640, 480, 1)).toEqual({
      x: 300,
      y: 80,
      width: 640,
      height: 480,
    });
  });

  it("scales the position and size by the zoom factor", () => {
    expect(scaleRect(300, 80, 640, 480, 1.5)).toEqual({
      x: 450,
      y: 120,
      width: 960,
      height: 720,
    });
  });

  it("scales down below 100% zoom", () => {
    expect(scaleRect(300, 80, 640, 480, 0.5)).toEqual({
      x: 150,
      y: 40,
      width: 320,
      height: 240,
    });
  });

  it("floors width and height at 1 for a zero-sized host", () => {
    const rect = scaleRect(0, 0, 0, 0, 1.5);
    expect(rect.width).toBe(1);
    expect(rect.height).toBe(1);
  });
});
