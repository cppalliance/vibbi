// @vitest-environment jsdom
import { onCleanup } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import type { GroupPanelPartInitParameters } from "dockview-core";

import { SolidPanel, type SolidPanelComponent } from "./SolidPanel";

// SolidPanel.init ignores its parameters (the component comes from the
// constructor), so a hollow stub is enough to drive a mount in these tests.
function stubInitParams(): GroupPanelPartInitParameters {
  return { params: {} } as unknown as GroupPanelPartInitParameters;
}

describe("SolidPanel", () => {
  it("init mounts the component into the panel element", () => {
    const probe: SolidPanelComponent = () => {
      const span = document.createElement("span");
      span.className = "probe";
      span.textContent = "probe-content";
      return span;
    };
    const panel = new SolidPanel(probe);

    panel.init(stubInitParams());

    expect(panel.element.querySelector(".probe")?.textContent).toBe(
      "probe-content",
    );
  });

  it("dispose runs the component's onCleanup exactly once and empties the element", () => {
    const cleanup = vi.fn<() => void>();
    const probe: SolidPanelComponent = () => {
      onCleanup(cleanup);
      const span = document.createElement("span");
      span.textContent = "probe-content";
      return span;
    };
    const panel = new SolidPanel(probe);

    panel.init(stubInitParams());
    expect(cleanup).not.toHaveBeenCalled();
    expect(panel.element.childNodes.length).toBeGreaterThan(0);

    panel.dispose();

    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(panel.element.childNodes.length).toBe(0);
  });

  it("dispose is idempotent and safe before init", () => {
    const cleanup = vi.fn<() => void>();
    const probe: SolidPanelComponent = () => {
      onCleanup(cleanup);
      return document.createElement("span");
    };
    const panel = new SolidPanel(probe);

    // Before init: no root to tear down, so this must be a no-op, not a throw.
    expect(() => panel.dispose()).not.toThrow();

    panel.init(stubInitParams());
    panel.dispose();
    panel.dispose();

    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
