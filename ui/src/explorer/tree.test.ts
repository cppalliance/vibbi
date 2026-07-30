import { describe, expect, it } from "vitest";

import type { DirEntry } from "../services/fs";
import { flattenVisibleTree } from "./tree";

const dir = (path: string, name = path): DirEntry => ({ name, isDir: true, path });
const file = (path: string, name = path): DirEntry => ({ name, isDir: false, path });

// The flatten logic backs both the rendered tree and its virtualizer, so these
// assertions pin the order, depth, and expand/collapse visibility rules.
describe("flattenVisibleTree", () => {
  it("lists roots at depth 0 without expanding them", () => {
    const rows = flattenVisibleTree(
      [{ name: "a", path: "/a" }, { name: "b", path: "/b" }],
      new Set(),
      {},
    );
    expect(rows).toEqual([
      { entry: dir("/a", "a"), depth: 0 },
      { entry: dir("/b", "b"), depth: 0 },
    ]);
  });

  it("includes an expanded directory's children at depth + 1 in order", () => {
    const rows = flattenVisibleTree(
      [{ name: "root", path: "/root" }],
      new Set(["/root"]),
      { "/root": [dir("/root/src", "src"), file("/root/readme.md", "readme.md")] },
    );
    expect(rows.map((r) => [r.entry.path, r.depth])).toEqual([
      ["/root", 0],
      ["/root/src", 1],
      ["/root/readme.md", 1],
    ]);
  });

  it("excludes children of collapsed subtrees even when cached", () => {
    const rows = flattenVisibleTree(
      [{ name: "root", path: "/root" }],
      new Set(["/root"]),
      {
        "/root": [dir("/root/src", "src")],
        "/root/src": [file("/root/src/main.ts", "main.ts")],
      },
    );
    expect(rows.map((r) => r.entry.path)).toEqual(["/root", "/root/src"]);
  });

  it("recurses through nested expanded directories with increasing depth", () => {
    const rows = flattenVisibleTree(
      [{ name: "root", path: "/root" }],
      new Set(["/root", "/root/src"]),
      {
        "/root": [dir("/root/src", "src"), file("/root/package.json", "package.json")],
        "/root/src": [file("/root/src/main.ts", "main.ts")],
      },
    );
    expect(rows.map((r) => [r.entry.path, r.depth])).toEqual([
      ["/root", 0],
      ["/root/src", 1],
      ["/root/src/main.ts", 2],
      ["/root/package.json", 1],
    ]);
  });

  it("treats an expanded directory with no cached listing as empty", () => {
    const rows = flattenVisibleTree(
      [{ name: "root", path: "/root" }],
      new Set(["/root", "/root/empty"]),
      { "/root": [dir("/root/empty", "empty")] },
    );
    expect(rows.map((r) => r.entry.path)).toEqual(["/root", "/root/empty"]);
  });
});
