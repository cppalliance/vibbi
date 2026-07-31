import { describe, expect, it } from "vitest";

import { diagnosticCounts, normalizePublishDiagnostics, type ProblemItem } from "./diagnostics";

describe("normalizePublishDiagnostics", () => {
  it("normalizes a file's diagnostics with range starts", () => {
    const params = {
      uri: "file:///a.rs",
      diagnostics: [
        {
          range: { start: { line: 4, character: 2 }, end: { line: 4, character: 9 } },
          severity: 1,
          message: "mismatched types",
          source: "rustc",
        },
      ],
    };
    expect(normalizePublishDiagnostics(params)).toEqual({
      uri: "file:///a.rs",
      items: [
        { severity: 1, message: "mismatched types", source: "rustc", line: 4, character: 2 },
      ],
    });
  });

  it("defaults a missing severity to error and a missing source to empty", () => {
    const params = {
      uri: "file:///a.ts",
      diagnostics: [{ range: { start: { line: 0, character: 0 } }, message: "oops" }],
    };
    expect(normalizePublishDiagnostics(params)).toEqual({
      uri: "file:///a.ts",
      items: [{ severity: 1, message: "oops", source: "", line: 0, character: 0 }],
    });
  });

  it("returns an empty item list when diagnostics are cleared", () => {
    expect(normalizePublishDiagnostics({ uri: "file:///a.rs", diagnostics: [] })).toEqual({
      uri: "file:///a.rs",
      items: [],
    });
  });

  it("skips entries missing a message or a range", () => {
    const params = {
      uri: "file:///a.rs",
      diagnostics: [
        { message: "no range" },
        { range: { start: { line: 1, character: 0 } } },
        { range: { start: { line: 2, character: 0 } }, message: "ok" },
      ],
    };
    const result = normalizePublishDiagnostics(params);
    expect(result?.items).toEqual([
      { severity: 1, message: "ok", source: "", line: 2, character: 0 },
    ]);
  });

  it("returns null when the payload has no uri", () => {
    expect(normalizePublishDiagnostics({ diagnostics: [] })).toBeNull();
    expect(normalizePublishDiagnostics(null)).toBeNull();
  });
});

describe("diagnosticCounts", () => {
  const item = (severity: number): ProblemItem => ({
    severity,
    message: "m",
    source: "",
    line: 0,
    character: 0,
  });

  it("totals errors and warnings across files, ignoring info/hint", () => {
    const map = new Map<string, readonly ProblemItem[]>([
      ["file:///a.rs", [item(1), item(2), item(3)]],
      ["file:///b.rs", [item(1), item(4)]],
    ]);
    expect(diagnosticCounts(map)).toEqual({ errors: 2, warnings: 1 });
  });

  it("is zero for an empty map", () => {
    expect(diagnosticCounts(new Map())).toEqual({ errors: 0, warnings: 0 });
  });
});
