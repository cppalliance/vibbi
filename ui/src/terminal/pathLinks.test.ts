import { describe, expect, it } from "vitest";

import { findPathLinks } from "./pathLinks";

describe("findPathLinks", () => {
  it("detects an absolute Windows path", () => {
    const line = "Open C:\\Users\\Vinnie\\app.ts here";
    expect(findPathLinks(line)).toEqual([
      { start: 5, end: 27, path: "C:\\Users\\Vinnie\\app.ts" },
    ]);
  });

  it("detects a forward-slash Windows path", () => {
    const line = "cwd C:/Users/Vinnie/app.ts";
    expect(findPathLinks(line)).toEqual([
      { start: 4, end: 26, path: "C:/Users/Vinnie/app.ts" },
    ]);
  });

  it("detects a quoted path containing spaces", () => {
    const line = 'open "C:\\Program Files\\my app\\main.rs" now';
    expect(findPathLinks(line)).toEqual([
      { start: 6, end: 37, path: "C:\\Program Files\\my app\\main.rs" },
    ]);
  });

  it("peels a :line:col suffix off a path", () => {
    const line = "  at C:\\src\\lib\\mod.rs:42:7";
    expect(findPathLinks(line)).toEqual([
      { start: 5, end: 27, path: "C:\\src\\lib\\mod.rs", line: 42, column: 7 },
    ]);
  });

  it("peels a :line suffix with no column", () => {
    const line = "C:\\src\\main.ts:10";
    expect(findPathLinks(line)).toEqual([
      { start: 0, end: 17, path: "C:\\src\\main.ts", line: 10 },
    ]);
  });

  it("detects multiple paths on one line", () => {
    const line = "C:\\a\\b.ts:1:2 and D:\\c\\d.rs";
    expect(findPathLinks(line)).toEqual([
      { start: 0, end: 13, path: "C:\\a\\b.ts", line: 1, column: 2 },
      { start: 18, end: 27, path: "D:\\c\\d.rs" },
    ]);
  });

  it("trims trailing sentence punctuation", () => {
    const line = "see C:\\a\\b.ts.";
    expect(findPathLinks(line)).toEqual([
      { start: 4, end: 13, path: "C:\\a\\b.ts" },
    ]);
  });

  it("returns an empty array for ordinary prose", () => {
    expect(findPathLinks("the quick brown fox jumps over the lazy dog")).toEqual([]);
  });

  it("does not treat a URL as a file path", () => {
    expect(findPathLinks("see https://example.com/page for details")).toEqual([]);
  });

  it("does not treat an ordinary quoted string as a path", () => {
    expect(findPathLinks('he said "hello world" today')).toEqual([]);
  });

  it("does not treat a bare time or ratio as a path", () => {
    expect(findPathLinks("build finished at 12:30 with ratio 3:4")).toEqual([]);
  });
});
