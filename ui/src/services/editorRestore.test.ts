import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SerializedDockview } from "dockview-core";

// Mock the filesystem boundary so prepareEditorRestore's re-read is
// deterministic: known paths resolve to content, one path rejects (a file
// moved or deleted since the layout was saved).
vi.mock("./fs", () => ({
  readFile: vi.fn(async (path: string) => {
    if (path === "/w/gone.ts") {
      throw new Error("no such file");
    }
    return `content of ${path}`;
  }),
}));

import {
  clearEditorRestore,
  prepareEditorRestore,
  restorableEditorPanels,
  restoredEditorContent,
} from "./editorRestore";

// Builds a minimal SerializedDockview whose only field the pure extraction
// reads is `panels`. The grid is a bare placeholder to satisfy the type.
function layout(
  panels: Record<string, { params?: Record<string, unknown> }>,
): SerializedDockview {
  return {
    grid: { root: { type: "branch", data: [] }, width: 0, height: 0, orientation: "HORIZONTAL" },
    panels,
  } as unknown as SerializedDockview;
}

describe("restorableEditorPanels", () => {
  it("returns file-backed editor panels with their path", () => {
    const serialized = layout({
      "editor:doc-1": { params: { docId: "doc-1", path: "/w/a.ts" } },
      "editor:doc-2": { params: { docId: "doc-2", path: "/w/b.rs" } },
    });
    expect(restorableEditorPanels(serialized)).toEqual([
      { panelId: "editor:doc-1", path: "/w/a.ts" },
      { panelId: "editor:doc-2", path: "/w/b.rs" },
    ]);
  });

  it("skips untitled editor panels (no path)", () => {
    const serialized = layout({
      "editor:doc-1": { params: { docId: "doc-1" } },
      "editor:doc-2": { params: { docId: "doc-2", path: "/w/b.rs" } },
    });
    expect(restorableEditorPanels(serialized)).toEqual([
      { panelId: "editor:doc-2", path: "/w/b.rs" },
    ]);
  });

  it("ignores non-editor panels even when they carry a path", () => {
    const serialized = layout({
      sidebar: { params: {} },
      "chat-1": { params: { path: "/w/not-a-file.ts" } },
      terminal: { params: {} },
      "editor:doc-1": { params: { docId: "doc-1", path: "/w/a.ts" } },
    });
    expect(restorableEditorPanels(serialized)).toEqual([
      { panelId: "editor:doc-1", path: "/w/a.ts" },
    ]);
  });

  it("treats a missing params bag as not restorable", () => {
    const serialized = layout({
      "editor:doc-1": {},
      "editor:doc-2": { params: { path: "/w/b.rs" } },
    });
    expect(restorableEditorPanels(serialized)).toEqual([
      { panelId: "editor:doc-2", path: "/w/b.rs" },
    ]);
  });

  it("rejects a non-string or empty path", () => {
    const serialized = layout({
      "editor:doc-1": { params: { path: 42 } },
      "editor:doc-2": { params: { path: "" } },
      "editor:doc-3": { params: { path: "/w/c.ts" } },
    });
    expect(restorableEditorPanels(serialized)).toEqual([
      { panelId: "editor:doc-3", path: "/w/c.ts" },
    ]);
  });

  it("returns an empty list when there are no panels", () => {
    expect(restorableEditorPanels(layout({}))).toEqual([]);
  });
});

describe("prepareEditorRestore", () => {
  beforeEach(() => {
    clearEditorRestore();
  });

  it("caches content for readable file-backed panels only", async () => {
    const serialized = layout({
      sidebar: { params: {} },
      "editor:doc-1": { params: { path: "/w/a.ts" } },
      "editor:doc-2": { params: { path: "/w/b.rs" } },
      // A file since moved/deleted: its read rejects, so it must NOT be cached
      // (this is what makes dropUnrestoredEditorPanels remove it rather than
      // leave an empty ghost tab).
      "editor:doc-3": { params: { path: "/w/gone.ts" } },
      // Untitled buffer: no path, never restorable.
      "editor:doc-4": { params: {} },
    });

    await prepareEditorRestore(serialized);

    expect(restoredEditorContent("editor:doc-1")).toBe("content of /w/a.ts");
    expect(restoredEditorContent("editor:doc-2")).toBe("content of /w/b.rs");
    expect(restoredEditorContent("editor:doc-3")).toBeUndefined();
    expect(restoredEditorContent("editor:doc-4")).toBeUndefined();
  });

  it("clearEditorRestore drops the cached content", async () => {
    await prepareEditorRestore(
      layout({ "editor:doc-1": { params: { path: "/w/a.ts" } } }),
    );
    expect(restoredEditorContent("editor:doc-1")).toBe("content of /w/a.ts");
    clearEditorRestore();
    expect(restoredEditorContent("editor:doc-1")).toBeUndefined();
  });
});
