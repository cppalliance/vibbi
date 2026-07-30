import { describe, expect, it } from "vitest";

import {
  SIDEBAR_PANEL_ID,
  needsSidebarPanel,
  sideBarViewKind,
} from "./sidebarPanel";

describe("sideBarViewKind", () => {
  it("maps explorer and search to their own bodies", () => {
    expect(sideBarViewKind("explorer")).toBe("explorer");
    expect(sideBarViewKind("search")).toBe("search");
  });

  it("falls back to a placeholder for views without a body yet", () => {
    expect(sideBarViewKind("scm")).toBe("placeholder");
    expect(sideBarViewKind("run")).toBe("placeholder");
  });
});

describe("needsSidebarPanel", () => {
  it("is true when a restored layout has no side bar panel", () => {
    expect(needsSidebarPanel(["editor:welcome", "terminal", "problems"])).toBe(
      true,
    );
  });

  it("is true for an empty (edge-case) panel list", () => {
    expect(needsSidebarPanel([])).toBe(true);
  });

  it("is false when the side bar panel is already present", () => {
    expect(
      needsSidebarPanel(["editor:welcome", SIDEBAR_PANEL_ID, "terminal"]),
    ).toBe(false);
  });
});
