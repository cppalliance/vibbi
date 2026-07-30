import { describe, expect, it } from "vitest";

import type { GitLineChange } from "../services/git";
import { expandGitChanges } from "./gitGutter";

describe("expandGitChanges", () => {
  it("expands an added run over its whole inclusive span", () => {
    const changes: GitLineChange[] = [{ kind: "added", start: 3, end: 5 }];
    const map = expandGitChanges(changes);
    expect([...map.entries()].sort((a, b) => a[0] - b[0])).toEqual([
      [3, "added"],
      [4, "added"],
      [5, "added"],
    ]);
  });

  it("marks a single line for a modification", () => {
    const map = expandGitChanges([{ kind: "modified", start: 7, end: 7 }]);
    expect(map.get(7)).toBe("modified");
    expect(map.size).toBe(1);
  });

  it("marks a deleted run's single adjacent line", () => {
    const map = expandGitChanges([{ kind: "deleted", start: 2, end: 2 }]);
    expect(map.get(2)).toBe("deleted");
    expect(map.size).toBe(1);
  });

  it("merges several runs of different kinds", () => {
    const changes: GitLineChange[] = [
      { kind: "modified", start: 1, end: 1 },
      { kind: "added", start: 4, end: 5 },
      { kind: "deleted", start: 8, end: 8 },
    ];
    const map = expandGitChanges(changes);
    expect(map.get(1)).toBe("modified");
    expect(map.get(4)).toBe("added");
    expect(map.get(5)).toBe("added");
    expect(map.get(8)).toBe("deleted");
    expect(map.size).toBe(4);
  });

  it("returns an empty map for no changes", () => {
    expect(expandGitChanges([]).size).toBe(0);
  });
});
