import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadLayoutMock } = vi.hoisted(() => ({
  loadLayoutMock: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("../bindings", () => ({
  commands: {
    loadLayout: loadLayoutMock,
  },
}));

beforeEach(() => {
  vi.resetModules();
  loadLayoutMock.mockReset();
});

describe("loadLayout validation", () => {
  it("returns null when nothing was persisted", async () => {
    loadLayoutMock.mockResolvedValue(null);
    const { loadLayout } = await import("./layout");
    expect(await loadLayout()).toBeNull();
  });

  it("returns the parsed layout for a full toJSON-shaped payload", async () => {
    // Mirror the real dockview-core toJSON() shape (grid + panels + activeGroup)
    // so the guard is exercised against what actually gets persisted.
    const layout = {
      grid: { root: {}, width: 1200, height: 800, orientation: "HORIZONTAL" },
      panels: { editor: { id: "editor", contentComponent: "editor" } },
      activeGroup: "1",
    };
    loadLayoutMock.mockResolvedValue(JSON.stringify(layout));
    const { loadLayout } = await import("./layout");
    expect(await loadLayout()).toEqual(layout);
  });

  it("degrades to null when the shape has no grid", async () => {
    loadLayoutMock.mockResolvedValue(JSON.stringify({ panels: {} }));
    const { loadLayout } = await import("./layout");
    expect(await loadLayout()).toBeNull();
  });

  it("degrades to null when the JSON is not an object", async () => {
    loadLayoutMock.mockResolvedValue("\"just a string\"");
    const { loadLayout } = await import("./layout");
    expect(await loadLayout()).toBeNull();
  });

  it("degrades to null on malformed JSON", async () => {
    loadLayoutMock.mockResolvedValue("{ not json");
    const { loadLayout } = await import("./layout");
    expect(await loadLayout()).toBeNull();
  });
});
