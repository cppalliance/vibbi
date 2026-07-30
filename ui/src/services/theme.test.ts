import { describe, expect, it } from "vitest";

import { nextTheme } from "./theme";

describe("nextTheme", () => {
  it("toggles dark to light", () => {
    expect(nextTheme("dark")).toBe("light");
  });

  it("toggles light to dark", () => {
    expect(nextTheme("light")).toBe("dark");
  });

  it("is its own inverse over two applications", () => {
    expect(nextTheme(nextTheme("dark"))).toBe("dark");
    expect(nextTheme(nextTheme("light"))).toBe("light");
  });
});
