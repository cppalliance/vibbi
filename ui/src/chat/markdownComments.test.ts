import { describe, expect, it } from "vitest";

import { stripHtmlComments } from "./markdownComments";

describe("stripHtmlComments", () => {
  it("removes a single-line comment", () => {
    expect(stripHtmlComments("intro\n<!-- hide me -->\noutro")).toBe(
      "intro\n\noutro",
    );
  });

  it("removes a multi-line comment", () => {
    expect(stripHtmlComments("a\n<!--\nload this\n-->\nb")).toBe("a\n\nb");
  });

  it("removes an inline comment within a line of prose", () => {
    expect(stripHtmlComments("before <!-- note --> after")).toBe(
      "before  after",
    );
  });

  it("preserves a comment inside a fenced code block", () => {
    const source = "```html\n<!-- keep this -->\n```";
    expect(stripHtmlComments(source)).toBe(source);
  });

  it("removes a comment outside a fence but keeps one inside", () => {
    const source = "<!-- drop -->\n```html\n<!-- keep -->\n```\ntail";
    expect(stripHtmlComments(source)).toBe("\n```html\n<!-- keep -->\n```\ntail");
  });

  it("leaves source without comments unchanged", () => {
    const source = "# Title\n\n<general-principle>\n\ntext";
    expect(stripHtmlComments(source)).toBe(source);
  });

  it("keeps a comment in a tilde-fenced block", () => {
    const source = "~~~\n<!-- shown -->\n~~~";
    expect(stripHtmlComments(source)).toBe(source);
  });
});
