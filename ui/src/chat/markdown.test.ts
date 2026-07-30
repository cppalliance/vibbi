// @vitest-environment jsdom
//
// DOMPurify needs a real `window`, so this file runs under jsdom (the rest of
// the suite stays in the fast node environment).
import { describe, expect, it } from "vitest";

import { renderMarkdown, sanitizeHtml } from "./markdown";

describe("renderMarkdown escapes raw HTML in model output", () => {
  it("never turns a source <script> into a live element", () => {
    const html = renderMarkdown("Hello <script>alert('xss')</script> world");
    // The tag is escaped to inert text, not emitted as executable markup.
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Hello");
  });

  it("never turns a source <img onerror> into a live element", () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)">');
    // No real <img> tag exists, so the onerror handler can never fire.
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img");
  });

  it("does not create a link for a javascript: URL", () => {
    const html = renderMarkdown("[click](javascript:alert(1))");
    expect(html).not.toContain("<a");
    expect(html).not.toContain("href=");
  });

  it("hardens surviving links to open safely", () => {
    const html = renderMarkdown("[docs](https://example.com)");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
  });
});

describe("renderMarkdown normal markdown", () => {
  it("renders headings, lists, and fenced code", () => {
    const html = renderMarkdown(
      ["# Title", "", "- one", "- two", "", "```js", "const x = 1;", "```", ""].join("\n"),
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<li>two</li>");
    expect(html).toContain("<pre");
    expect(html).toContain("<code");
    // The fenced block is tokenized: the keyword class survives sanitization.
    expect(html).toContain("tok-keyword");
  });

  it("keeps inline code as text, not markup", () => {
    const html = renderMarkdown("use `const` here");
    expect(html).toContain("<code>const</code>");
  });
});

describe("sanitizeHtml strips dangerous HTML", () => {
  it("removes a <script> tag and its contents", () => {
    const clean = sanitizeHtml("<p>ok</p><script>steal()</script>");
    expect(clean.toLowerCase()).not.toContain("<script");
    expect(clean).not.toContain("steal()");
    expect(clean).toContain("<p>ok</p>");
  });

  it("removes event-handler attributes and disallowed tags", () => {
    const clean = sanitizeHtml(
      '<div onclick="steal()">hi</div><iframe src="evil"></iframe><b>bold</b>',
    );
    expect(clean.toLowerCase()).not.toContain("onclick");
    expect(clean.toLowerCase()).not.toContain("<iframe");
    // Allowed formatting and text survive the strip.
    expect(clean).toContain("<b>bold</b>");
    expect(clean).toContain("hi");
  });

  it("drops an onerror handler and the img that carries it", () => {
    const clean = sanitizeHtml('<img src=x onerror="alert(1)">');
    expect(clean.toLowerCase()).not.toContain("onerror");
    expect(clean.toLowerCase()).not.toContain("<img");
  });

  it("neutralizes a javascript: href", () => {
    const clean = sanitizeHtml('<a href="javascript:alert(1)">x</a>');
    expect(clean.toLowerCase()).not.toContain("javascript:");
  });
});
