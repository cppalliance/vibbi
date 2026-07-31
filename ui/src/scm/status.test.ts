import { describe, expect, it } from "vitest";

import type { GitFileStatus } from "../services/git";
import { statusBadge } from "./status";

describe("statusBadge", () => {
  it("maps each status to its VS Code letter", () => {
    expect(statusBadge("modified").letter).toBe("M");
    expect(statusBadge("added").letter).toBe("A");
    expect(statusBadge("deleted").letter).toBe("D");
    expect(statusBadge("renamed").letter).toBe("R");
    expect(statusBadge("untracked").letter).toBe("U");
    expect(statusBadge("conflicted").letter).toBe("!");
  });

  it("gives every status a non-empty tooltip", () => {
    const all: GitFileStatus[] = [
      "modified",
      "added",
      "deleted",
      "renamed",
      "untracked",
      "conflicted",
    ];
    for (const status of all) {
      expect(statusBadge(status).title.length).toBeGreaterThan(0);
    }
  });
});
