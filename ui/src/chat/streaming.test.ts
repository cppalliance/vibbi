// @vitest-environment jsdom
//
// The streaming path builds real DOM (smd's append-only renderer) and the
// finalized-DOM detector needs DOMPurify, so this file runs under jsdom. Shiki
// is initialized once in `beforeAll` so the fence-close upgrade highlights from
// the bundled grammars/theme, offline and deterministically.
import { beforeAll, describe, expect, it } from "vitest";
import { parser, parser_end, parser_write } from "streaming-markdown";

import { anyspherePalette } from "./anysphereTheme";
import { initHighlighter } from "./markdown";
import {
  createHardenedRenderer,
  createStreamController,
  detectSanitizerBreach,
  hardenUrl,
} from "./streaming";

beforeAll(async () => {
  await initHighlighter();
});

// Feeds `chunks` to a fresh smd parser with the hardened renderer (no Shiki
// upgrade) and returns the finished bubble's HTML. This isolates the smd feed +
// URL/link hardening, which is what the incremental-vs-atomic property is about.
function renderChunks(chunks: readonly string[]): string {
  const root = document.createElement("div");
  const p = parser(createHardenedRenderer(root));
  for (const chunk of chunks) {
    parser_write(p, chunk);
  }
  parser_end(p);
  return root.innerHTML;
}

// Every single-character chunking of `text` (the extreme case that splits inside
// every `**`, fence, and `[link](url)`), plus a few coarser splits.
function chunkings(text: string): string[][] {
  const perChar = [...text].map((ch) => ch);
  const splits: string[][] = [perChar, [text]];
  for (const size of [2, 3, 5, 7]) {
    const parts: string[] = [];
    for (let i = 0; i < text.length; i += size) {
      parts.push(text.slice(i, i + size));
    }
    splits.push(parts);
  }
  return splits;
}

describe("incremental smd rendering equals an atomic render", () => {
  const fixture = [
    "# Heading",
    "",
    "A paragraph with **bold**, *emphasis*, and `inline code`.",
    "",
    "- first item",
    "- second with a [link](https://example.com)",
    "",
    "```js",
    "const x = 1;",
    "const y = x + 2;",
    "```",
    "",
    "> a short quote",
    "",
  ].join("\n");

  it("produces the same finalized DOM no matter where chunk boundaries fall", () => {
    const atomic = renderChunks([fixture]);
    for (const chunks of chunkings(fixture)) {
      expect(renderChunks(chunks)).toBe(atomic);
    }
  });

  it("buffers partial bold/fence/link so no split flashes broken markup", () => {
    // Each of these deliberately splits mid-token; the finished DOM must still
    // equal the atomic render (the buffered constructs resolve identically).
    const midBold = ["Text **bo", "ld** end"];
    const midLink = ["See [do", "cs](https://ex", "ample.com) now"];
    const midFence = ["```", "ts\ncon", "st a = 1;\n``", "`\n"];
    for (const chunks of [midBold, midLink, midFence]) {
      const full = chunks.join("");
      expect(renderChunks(chunks)).toBe(renderChunks([full]));
    }
  });
});

describe("fenced code upgrades to Shiki on fence close", () => {
  it("highlights a closed block with the Anysphere theme and a copy button", async () => {
    const root = document.createElement("div");
    const controller = createStreamController(root);
    const source = ['```js', 'const s = "hi";', "```", ""].join("\n");
    for (const ch of [...source]) {
      controller.write(ch);
    }
    await controller.end();

    const pre = root.querySelector("pre.vibbi-chat-code");
    expect(pre).not.toBeNull();
    expect(root.innerHTML).toContain('class="vibbi-chat-copy"');
    // The keyword token carries the Anysphere keyword colour, proving the reused
    // Shiki highlighter ran offline over the closed block.
    expect(root.innerHTML.toLowerCase()).toContain(
      `color:${anyspherePalette.keyword.toLowerCase()}`,
    );
    // The exact code text survives so the copy button can read it back.
    expect(root.textContent).toContain('const s = "hi";');
  });
});

describe("mid-stream XSS never reaches the live DOM", () => {
  // A payload whose dangerous tokens straddle chunk boundaries (fed one
  // character at a time), plus one legitimate link to prove hardening applies.
  const payload = [
    "<script>alert(1)</script>",
    "",
    "<img src=x onerror=alert(1)>",
    "",
    "[bad](javascript:alert)",
    "",
    "[worse](data:text/html,hi)",
    "",
    "[ok](https://example.com)",
    "",
  ].join("\n");

  function renderPayload(): HTMLElement {
    const root = document.createElement("div");
    const p = parser(createHardenedRenderer(root));
    for (const ch of [...payload]) {
      parser_write(p, ch);
    }
    parser_end(p);
    return root;
  }

  it("never builds a live <script> element or an on* handler", () => {
    const root = renderPayload();
    expect(root.querySelector("script")).toBeNull();
    expect(root.querySelector("img")).toBeNull();
    for (const el of Array.from(root.querySelectorAll("*"))) {
      for (const attr of el.getAttributeNames()) {
        expect(attr.toLowerCase().startsWith("on")).toBe(false);
      }
    }
  });

  it("drops javascript: and data: link URLs", () => {
    const root = renderPayload();
    expect(root.querySelector('a[href^="javascript:"]')).toBeNull();
    expect(root.querySelector('a[href^="data:"]')).toBeNull();
    // The blocked links keep their text but carry no href at all.
    expect(root.innerHTML.toLowerCase()).not.toContain("javascript:");
    expect(root.innerHTML.toLowerCase()).not.toContain("data:text/html");
  });

  it("hardens a legitimate link with target and rel", () => {
    const root = renderPayload();
    const link = root.querySelector('a[href="https://example.com"]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute("target")).toBe("_blank");
    expect(link?.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("streamed images never carry a fetchable src", () => {
  // Each image src is a different threat: a plain http beacon, a javascript:
  // scheme, and a data: URL. None may reach the live <img> during streaming,
  // because a live src makes the webview fetch it immediately.
  const cases = [
    "![alt](http://evil/beacon.gif)",
    "![alt](javascript:alert(1))",
    "![alt](data:image/gif;base64,AAAA)",
  ];

  function renderImage(markdown: string): HTMLElement {
    const root = document.createElement("div");
    const p = parser(createHardenedRenderer(root));
    for (const ch of [...markdown]) {
      parser_write(p, ch);
    }
    parser_end(p);
    return root;
  }

  it("builds an <img> with no src attribute for any image URL", () => {
    for (const markdown of cases) {
      const root = renderImage(markdown);
      const img = root.querySelector("img");
      expect(img).not.toBeNull();
      expect(img?.hasAttribute("src")).toBe(false);
      expect(img?.getAttribute("src")).toBeNull();
    }
  });

  it("leaves no fetch-triggering src anywhere in the live DOM", () => {
    for (const markdown of cases) {
      const root = renderImage(markdown);
      expect(root.querySelector("[src]")).toBeNull();
      expect(root.innerHTML.toLowerCase()).not.toContain("src=");
    }
  });
});

describe("hardenUrl scheme allow-list", () => {
  it("keeps http(s), mailto, and relative URLs", () => {
    expect(hardenUrl("https://example.com")).toBe("https://example.com");
    expect(hardenUrl("http://example.com")).toBe("http://example.com");
    expect(hardenUrl("mailto:a@b.com")).toBe("mailto:a@b.com");
    expect(hardenUrl("/local/path")).toBe("/local/path");
    expect(hardenUrl("#anchor")).toBe("#anchor");
  });

  it("drops javascript:, data:, and other dangerous schemes", () => {
    expect(hardenUrl("javascript:alert(1)")).toBeNull();
    expect(hardenUrl("JavaScript:alert(1)")).toBeNull();
    expect(hardenUrl("data:text/html,<script>")).toBeNull();
    expect(hardenUrl("vbscript:msgbox(1)")).toBeNull();
    expect(hardenUrl("file:///etc/passwd")).toBeNull();
    // A control character must not smuggle a scheme past the check.
    expect(hardenUrl("java\tscript:alert(1)")).toBeNull();
    expect(hardenUrl("   ")).toBeNull();
  });
});

describe("detectSanitizerBreach flags stripped constructs", () => {
  it("returns false for clean smd output", () => {
    const clean = renderChunks([
      "Prose with **bold** and a [link](https://example.com).\n\n- one\n- two\n",
    ]);
    expect(detectSanitizerBreach(clean)).toBe(false);
  });

  it("returns true when a script or handler would be removed", () => {
    expect(detectSanitizerBreach("<p>ok</p><script>steal()</script>")).toBe(true);
    expect(detectSanitizerBreach('<img src=x onerror="alert(1)">')).toBe(true);
  });
});
