import { describe, expect, it } from "vitest";

import {
  SIDEBAR_PANEL_ID,
  activityBarClick,
  needsSidebarPanel,
  sideBarViewKind,
} from "./sidebarPanel";

describe("sideBarViewKind", () => {
  it("maps explorer, search, scm, and outline to their own bodies", () => {
    expect(sideBarViewKind("explorer")).toBe("explorer");
    expect(sideBarViewKind("search")).toBe("search");
    expect(sideBarViewKind("scm")).toBe("scm");
    expect(sideBarViewKind("outline")).toBe("outline");
  });

  it("falls back to a placeholder for views without a body yet", () => {
    expect(sideBarViewKind("run")).toBe("placeholder");
  });
});

describe("activityBarClick", () => {
  it("collapses when the active view's icon is clicked while open", () => {
    expect(activityBarClick("explorer", "explorer", true)).toBe("collapse");
  });

  it("shows when the active view's icon is clicked while collapsed", () => {
    expect(activityBarClick("explorer", "explorer", false)).toBe("show");
  });

  it("shows when a different view's icon is clicked", () => {
    expect(activityBarClick("search", "explorer", true)).toBe("show");
    expect(activityBarClick("search", "explorer", false)).toBe("show");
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
