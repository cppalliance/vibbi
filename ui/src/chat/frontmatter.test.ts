import { describe, expect, it } from "vitest";

import { parseFrontmatter } from "./frontmatter";

describe("parseFrontmatter", () => {
  it("parses a single field and strips the block from the body", () => {
    const result = parseFrontmatter("---\ntitle: Hi\n---\n# Body\n");
    expect(result.fields).toEqual([{ key: "title", value: "Hi" }]);
    expect(result.body).toBe("# Body\n");
  });

  it("parses multiple fields", () => {
    const result = parseFrontmatter("---\ntitle: A\nauthor: B\n---\ntext");
    expect(result.fields).toEqual([
      { key: "title", value: "A" },
      { key: "author", value: "B" },
    ]);
    expect(result.body).toBe("text");
  });

  it("folds an indented continuation line into the previous value", () => {
    const result = parseFrontmatter(
      "---\ndescription: one\n  two three\n---\nbody",
    );
    expect(result.fields).toEqual([
      { key: "description", value: "one two three" },
    ]);
  });

  it("returns the whole source as body when there is no frontmatter", () => {
    const source = "# Title\n\ntext";
    expect(parseFrontmatter(source)).toEqual({ fields: [], body: source });
  });

  it("does not treat a non-leading --- as frontmatter", () => {
    const source = "intro\n\n---\ntitle: X\n---\n";
    expect(parseFrontmatter(source)).toEqual({ fields: [], body: source });
  });

  it("ignores a leading thematic break that holds no field", () => {
    // `---\n\n---` is two thematic breaks, not frontmatter: no fields, untouched.
    const source = "---\n\n---\nbody";
    expect(parseFrontmatter(source)).toEqual({ fields: [], body: source });
  });
});
