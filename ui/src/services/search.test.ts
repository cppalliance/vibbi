import { describe, expect, it } from "vitest";

import { normalizeResults, toRawOptions } from "./search";

describe("toRawOptions", () => {
  it("maps camelCase flags to the snake_case wire shape", () => {
    const raw = toRawOptions({ caseSensitive: true, isRegex: true });
    expect(raw).toEqual({
      case_sensitive: true,
      is_regex: true,
      include_glob: null,
      exclude_glob: null,
      max_results: null,
    });
  });

  it("passes globs and cap through, sending empty globs as null", () => {
    const raw = toRawOptions({
      caseSensitive: false,
      isRegex: false,
      includeGlob: "*.rs",
      excludeGlob: "",
      maxResults: 50,
    });
    expect(raw.include_glob).toBe("*.rs");
    expect(raw.exclude_glob).toBeNull();
    expect(raw.max_results).toBe(50);
  });
});

describe("normalizeResults", () => {
  it("normalizes the snake_case wire shape into camelCase, grouped by file", () => {
    const results = normalizeResults({
      files: [
        {
          path: "/root/a.txt",
          matches: [
            {
              line: 2,
              column: 7,
              line_text: "hello needle here",
              match_start: 6,
              match_end: 12,
            },
          ],
        },
      ],
      total_matches: 1,
      truncated: false,
    });

    expect(results.totalMatches).toBe(1);
    expect(results.truncated).toBe(false);
    expect(results.files).toHaveLength(1);
    // The assertions above prove files has one entry with one match.
    const match = results.files[0]!.matches[0];
    expect(match).toEqual({
      line: 2,
      column: 7,
      lineText: "hello needle here",
      matchStart: 6,
      matchEnd: 12,
    });
  });
});
