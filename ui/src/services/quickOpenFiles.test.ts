import { describe, expect, it } from "vitest";

import type { WorkspaceRoot } from "./fs";
import type { QuickPickItem } from "./quickOpen";
import {
  displayPath,
  fileQuickPickItem,
  filterFilesByPath,
} from "./quickOpenFiles";

const roots: WorkspaceRoot[] = [
  { name: "vibbi", path: "/home/me/vibbi" },
  { name: "inner", path: "/home/me/vibbi/inner" },
];

describe("displayPath", () => {
  it("shows a path relative to its root, prefixed by the root name", () => {
    expect(displayPath("/home/me/vibbi/ui/src/app.ts", roots)).toBe(
      "vibbi/ui/src/app.ts",
    );
  });

  it("prefers the deepest containing root", () => {
    // Both roots contain this file; the nested root wins.
    expect(displayPath("/home/me/vibbi/inner/lib.rs", roots)).toBe(
      "inner/lib.rs",
    );
  });

  it("normalizes Windows separators", () => {
    const win: WorkspaceRoot[] = [{ name: "proj", path: "C:\\work\\proj" }];
    expect(displayPath("C:\\work\\proj\\src\\main.rs", win)).toBe(
      "proj/src/main.rs",
    );
  });

  it("returns just the root name for a file at the root", () => {
    expect(displayPath("/home/me/vibbi", roots)).toBe("vibbi");
  });

  it("falls back to the normalized absolute path when no root contains it", () => {
    expect(displayPath("/etc/hosts", roots)).toBe("/etc/hosts");
  });
});

describe("fileQuickPickItem", () => {
  it("uses the file name as label and the relative directory as description", () => {
    expect(fileQuickPickItem("/home/me/vibbi/ui/src/app.ts", roots)).toEqual({
      id: "/home/me/vibbi/ui/src/app.ts",
      label: "app.ts",
      description: "vibbi/ui/src",
    });
  });

  it("omits the description for a file directly under a root", () => {
    expect(fileQuickPickItem("/home/me/vibbi/README.md", roots)).toEqual({
      id: "/home/me/vibbi/README.md",
      label: "README.md",
      description: "vibbi",
    });
  });

  it("keeps the absolute path as the id so accepting opens that exact file", () => {
    const item = fileQuickPickItem("/home/me/vibbi/inner/lib.rs", roots);
    expect(item.id).toBe("/home/me/vibbi/inner/lib.rs");
    expect(item.label).toBe("lib.rs");
  });
});

describe("filterFilesByPath", () => {
  const items: QuickPickItem[] = [
    { id: "/w/vibbi/ui/src/app.ts", label: "app.ts", description: "vibbi/ui/src" },
    { id: "/w/vibbi/README.md", label: "README.md", description: "vibbi" },
    { id: "/w/vibbi/ui/src/main.rs", label: "main.rs", description: "vibbi/ui/src" },
  ];

  it("matches on a directory segment, not just the file name", () => {
    // "ui" appears only in the path, never in a file name.
    const result = filterFilesByPath(items, "ui");
    const ids = result.map((i) => i.id);
    expect(ids).toContain("/w/vibbi/ui/src/app.ts");
    expect(ids).toContain("/w/vibbi/ui/src/main.rs");
    expect(ids).not.toContain("/w/vibbi/README.md");
  });

  it("still matches on the file name", () => {
    const result = filterFilesByPath(items, "readme");
    expect(result.map((i) => i.id)).toEqual(["/w/vibbi/README.md"]);
  });

  it("returns all rows for an empty query", () => {
    expect(filterFilesByPath(items, "")).toHaveLength(3);
  });
});
