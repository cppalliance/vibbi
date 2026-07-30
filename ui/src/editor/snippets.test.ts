import { describe, expect, it } from "vitest";

import { languageSnippets } from "./snippets";

describe("languageSnippets", () => {
  it("returns snippets for a language that has a set", () => {
    const rust = languageSnippets("rust");
    const labels = rust.map((c) => c.label);
    expect(labels).toContain("fn");
    expect(labels).toContain("main");
    expect(labels).toContain("pf");
    expect(labels).toContain("test");
  });

  it("labels are unique within a language", () => {
    for (const lang of ["typescript", "javascript", "rust", "python", "html", "css"] as const) {
      const labels = languageSnippets(lang).map((c) => c.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it("carries a detail description and an apply behaviour per snippet", () => {
    for (const completion of languageSnippets("typescript")) {
      expect(completion.detail).toBeTruthy();
      // snippetCompletion attaches a function `apply` that expands the template.
      expect(typeof completion.apply).toBe("function");
    }
  });

  it("returns an empty list for languages without snippets", () => {
    expect(languageSnippets("json")).toEqual([]);
    expect(languageSnippets("plaintext")).toEqual([]);
  });
});
