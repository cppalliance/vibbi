import { describe, expect, it } from "vitest";

import {
  DEFAULT_ZOOM,
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  formatZoomPercent,
  stepZoom,
} from "./zoom";

describe("clampZoom", () => {
  it("keeps an in-range factor unchanged", () => {
    expect(clampZoom(1.0)).toBe(1.0);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it("clamps below the minimum up to MIN_ZOOM", () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM);
    expect(clampZoom(-5)).toBe(MIN_ZOOM);
  });

  it("clamps above the maximum down to MAX_ZOOM", () => {
    expect(clampZoom(10)).toBe(MAX_ZOOM);
  });

  it("falls back to the default for a non-finite input", () => {
    expect(clampZoom(Number.NaN)).toBe(DEFAULT_ZOOM);
    expect(clampZoom(Number.POSITIVE_INFINITY)).toBe(DEFAULT_ZOOM);
  });
});

describe("stepZoom", () => {
  it("steps in by about 10% without drift", () => {
    expect(stepZoom(1.0, "in")).toBe(1.1);
    expect(stepZoom(1.1, "in")).toBe(1.2);
  });

  it("steps out by about 10% without drift", () => {
    expect(stepZoom(1.0, "out")).toBe(0.9);
    expect(stepZoom(0.9, "out")).toBe(0.8);
  });

  it("does not step in past the maximum", () => {
    expect(stepZoom(MAX_ZOOM, "in")).toBe(MAX_ZOOM);
    expect(stepZoom(2.95, "in")).toBe(MAX_ZOOM);
  });

  it("does not step out past the minimum", () => {
    expect(stepZoom(MIN_ZOOM, "out")).toBe(MIN_ZOOM);
    expect(stepZoom(0.55, "out")).toBe(MIN_ZOOM);
  });
});

describe("resetting to the default", () => {
  it("uses a 100% factor", () => {
    expect(DEFAULT_ZOOM).toBe(1.0);
    expect(formatZoomPercent(DEFAULT_ZOOM)).toBe("100%");
  });
});

describe("formatZoomPercent", () => {
  it("renders whole percents", () => {
    expect(formatZoomPercent(1.0)).toBe("100%");
    expect(formatZoomPercent(0.5)).toBe("50%");
    expect(formatZoomPercent(1.5)).toBe("150%");
    expect(formatZoomPercent(3.0)).toBe("300%");
  });

  it("rounds a stepped factor to a whole percent", () => {
    expect(formatZoomPercent(1.1)).toBe("110%");
    expect(formatZoomPercent(0.9)).toBe("90%");
  });
});
