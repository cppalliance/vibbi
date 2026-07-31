import { describe, expect, it } from "vitest";

import { parseGoToLine } from "./navigation";

describe("parseGoToLine", () => {
  it("parses a bare line number (column defaults to 1)", () => {
    expect(parseGoToLine("42")).toEqual({ line: 42, column: 1 });
    expect(parseGoToLine("  7  ")).toEqual({ line: 7, column: 1 });
  });

  it("parses line:column", () => {
    expect(parseGoToLine("42:8")).toEqual({ line: 42, column: 8 });
  });

  it("clamps a zero/blank column to 1", () => {
    expect(parseGoToLine("42:0")).toEqual({ line: 42, column: 1 });
  });

  it("rejects a non-number, empty, or zero line", () => {
    expect(parseGoToLine("")).toBeNull();
    expect(parseGoToLine("abc")).toBeNull();
    expect(parseGoToLine("0")).toBeNull();
    expect(parseGoToLine("12x")).toBeNull();
  });
});
