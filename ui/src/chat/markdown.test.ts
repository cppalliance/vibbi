// @vitest-environment jsdom
//
// DOMPurify needs a real `window`, so this file runs under jsdom (the rest of
// the suite stays in the fast node environment). Shiki is initialized once in
// `beforeAll`; it highlights entirely offline from the bundled grammars/theme,
// no network, so these assertions are deterministic.
import { beforeAll, describe, expect, it } from "vitest";

import { anyspherePalette } from "./anysphereTheme";
import {
  initHighlighter,
  renderMarkdown,
  renderMarkdownDocument,
  renderMarkdownHighlighted,
  sanitizeDocumentHtml,
  sanitizeHtml,
} from "./markdown";

beforeAll(async () => {
  // Ensure the highlighter is ready so `renderMarkdown` (sync) highlights code
  // rather than falling back to plain text.
  await initHighlighter();
});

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
  it("renders headings, lists, and a highlighted fenced block with a copy button", () => {
    const html = renderMarkdown(
      ["# Title", "", "- one", "- two", "", "```js", "const x = 1;", "```", ""].join("\n"),
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<li>two</li>");
    // Shiki emits the block; our transformer tags it and adds the copy button,
    // and both survive sanitization.
    expect(html).toContain("<pre");
    expect(html).toContain("vibbi-chat-code");
    expect(html).toContain('class="vibbi-chat-copy"');
    // The block is tokenized with inline Anysphere colours (a coloured span).
    expect(html.toLowerCase()).toContain("color:");
  });

  it("keeps inline code as text, not markup", () => {
    const html = renderMarkdown("use `const` here");
    expect(html).toContain("<code>const</code>");
  });
});

describe("Shiki highlights offline in the Anysphere theme", () => {
  it("colours a string token with the Anysphere string colour", () => {
    const html = renderMarkdown(['```ts', 'const s = "hello";', "```"].join("\n"));
    // The string literal gets the Anysphere string colour, proving the theme is
    // applied from the local bundle (no CDN/fetch).
    expect(html.toLowerCase()).toContain(`color:${anyspherePalette.string.toLowerCase()}`);
    // The keyword `const` gets the Anysphere keyword colour.
    expect(html.toLowerCase()).toContain(`color:${anyspherePalette.keyword.toLowerCase()}`);
  });

  it("keeps the exact code text so the copy button can read it back", () => {
    const html = renderMarkdown(["```rust", "fn main() {}", "```"].join("\n"));
    // Stripping tags leaves the original code plus the button label.
    const text = html.replace(/<[^>]+>/g, "");
    expect(text).toContain("fn main() {}");
  });

  it("falls back to an escaped, unhighlighted block for unknown languages", () => {
    const html = renderMarkdown(["```made-up-lang", "<b>not markup</b>", "```"].join("\n"));
    expect(html).toContain("vibbi-chat-code");
    // Raw HTML inside code stays escaped text, never a live element.
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain("<b>not markup");
  });
});

describe("sanitizeHtml strips dangerous HTML but keeps Shiki styling", () => {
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

  it("keeps a Shiki token span's inline colour while stripping a handler", () => {
    const clean = sanitizeHtml(
      `<span style="color:${anyspherePalette.string}" onclick="steal()">"hi"</span>`,
    );
    // The colour survives so highlighting is preserved...
    expect(clean.toLowerCase()).toContain(`color:${anyspherePalette.string.toLowerCase()}`);
    // ...but the injected handler is gone.
    expect(clean.toLowerCase()).not.toContain("onclick");
  });
});

describe("sanitizeHtml enforces a color/font style allow-list", () => {
  it("drops a style carrying url() while keeping a legitimate token colour", () => {
    const clean = sanitizeHtml(
      '<span style="color:red;background:url(http://evil/x)">a</span>' +
        `<span style="color:${anyspherePalette.string}">b</span>`,
    );
    // The CSS-injection payload is gone with the whole non-conforming style...
    expect(clean.toLowerCase()).not.toContain("url(");
    expect(clean.toLowerCase()).not.toContain("evil");
    // ...but a valid hex token colour on the other span survives.
    expect(clean.toLowerCase()).toContain(`color:${anyspherePalette.string.toLowerCase()}`);
  });

  it("drops a style carrying expression()", () => {
    const clean = sanitizeHtml('<span style="width:expression(alert(1))">x</span>');
    expect(clean.toLowerCase()).not.toContain("expression(");
    // No conforming declaration remains, so the style attribute is removed.
    expect(clean.toLowerCase()).not.toContain("style=");
    // The span itself is still allowed, just style-less.
    expect(clean).toContain("x");
  });

  it("keeps a hex colour paired with an allowed font declaration", () => {
    const clean = sanitizeHtml(
      `<span style="color:${anyspherePalette.keyword};font-style:italic">k</span>`,
    );
    expect(clean.toLowerCase()).toContain(`color:${anyspherePalette.keyword.toLowerCase()}`);
    expect(clean.toLowerCase()).toContain("font-style:italic");
  });

  it("drops a style whose comment could smuggle CSS past a naive filter", () => {
    const clean = sanitizeHtml('<span style="color:#fff;/* } */color:red">c</span>');
    expect(clean).not.toContain("/*");
    expect(clean.toLowerCase()).not.toContain("style=");
  });

  it("scopes tabindex to the code block and drops it elsewhere", () => {
    const clean = sanitizeHtml('<p tabindex="5">p</p><pre tabindex="0"><code>x</code></pre>');
    expect(clean).not.toContain('tabindex="5"');
    expect(clean).toContain('tabindex="0"');
  });
});

describe("renderMarkdownHighlighted awaits the highlighter before rendering", () => {
  it("returns a highlighted fenced block (final render awaits init)", async () => {
    const html = await renderMarkdownHighlighted(
      ["```ts", 'const s = "hi";', "```"].join("\n"),
    );
    // Because it awaits init, the keyword token is coloured rather than plain.
    expect(html.toLowerCase()).toContain(`color:${anyspherePalette.keyword.toLowerCase()}`);
    expect(html).toContain("vibbi-chat-code");
  });
});

describe("renderMarkdownDocument (the trusted preview path)", () => {
  it("renders frontmatter as a table, hides comments, keeps XML tags visible", async () => {
    const html = await renderMarkdownDocument(
      "---\ntitle: Hi\n---\n<!-- secret -->\n<overview>\n\n# Body",
    );
    expect(html).toContain("vibbi-frontmatter");
    expect(html).toContain("title");
    expect(html).toContain("Hi");
    // The HTML comment is hidden; the custom tag stays as escaped literal text.
    expect(html).not.toContain("secret");
    expect(html).toContain("&lt;overview&gt;");
    expect(html).toContain("Body");
  });
});

describe("image handling differs between document preview and chat", () => {
  const withImage = '<p><img src="a.png" alt="diagram"></p>';

  it("keeps images in the document (trusted file) sanitizer", () => {
    const clean = sanitizeDocumentHtml(withImage);
    expect(clean).toContain("<img");
    expect(clean).toContain('src="a.png"');
    expect(clean).toContain('alt="diagram"');
  });

  it("still strips images in the chat (untrusted output) sanitizer", () => {
    expect(sanitizeHtml(withImage)).not.toContain("<img");
  });

  it("drops a javascript: image source even in the document sanitizer", () => {
    // eslint-disable-next-line no-script-url -- asserting it is stripped
    const clean = sanitizeDocumentHtml('<img src="javascript:alert(1)" alt="x">');
    expect(clean).not.toContain("javascript:");
  });
});
