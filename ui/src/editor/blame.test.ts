import { describe, expect, it } from "vitest";

import type { GitBlameHunk } from "../services/git";
import { blameForLine, relativeTime } from "./blame";

// A fixed "now" for deterministic relative-time assertions.
const NOW = Date.UTC(2026, 0, 1, 0, 0, 0);
const now = (secondsAgo: number): number => NOW / 1000 - secondsAgo;

describe("relativeTime", () => {
  it("reads recent times as 'just now'", () => {
    expect(relativeTime(now(5), NOW)).toBe("just now");
  });

  it("formats minutes, hours, and days with singular/plural", () => {
    expect(relativeTime(now(60), NOW)).toBe("1 minute ago");
    expect(relativeTime(now(120), NOW)).toBe("2 minutes ago");
    expect(relativeTime(now(3600), NOW)).toBe("1 hour ago");
    expect(relativeTime(now(2 * 86_400), NOW)).toBe("2 days ago");
  });

  it("formats months and years", () => {
    expect(relativeTime(now(60 * 86_400), NOW)).toBe("2 months ago");
    expect(relativeTime(now(400 * 86_400), NOW)).toBe("1 year ago");
  });

  it("treats a future timestamp as 'just now'", () => {
    expect(relativeTime(now(-100), NOW)).toBe("just now");
  });
});

describe("blameForLine", () => {
  const hunks: GitBlameHunk[] = [
    { start_line: 1, line_count: 3, author: "A", time: 0, summary: "first", commit: "aaaaaaaa" },
    { start_line: 4, line_count: 2, author: "B", time: 0, summary: "second", commit: "bbbbbbbb" },
  ];

  it("finds the hunk covering a line", () => {
    expect(blameForLine(hunks, 1)?.author).toBe("A");
    expect(blameForLine(hunks, 3)?.author).toBe("A");
    expect(blameForLine(hunks, 4)?.author).toBe("B");
    expect(blameForLine(hunks, 5)?.author).toBe("B");
  });

  it("returns undefined for a line beyond the committed content", () => {
    expect(blameForLine(hunks, 6)).toBeUndefined();
    expect(blameForLine([], 1)).toBeUndefined();
  });
});
