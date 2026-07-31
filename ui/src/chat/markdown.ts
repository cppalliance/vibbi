// Renders assistant Markdown to SAFE HTML for the transcript. Model output is
// untrusted, so this is the one boundary where it becomes DOM: markdown-it
// turns Markdown into HTML with raw HTML disabled (so any `<script>`/`onerror=`
// in the source is emitted as text, not markup), and DOMPurify then sanitizes
// the result as defense in depth. Nothing else in the app inserts model HTML.
//
// Fenced code is highlighted with Shiki (VS Code's TextMate engine) using the
// same Cursor "Dark Anysphere" palette as the editor, so chat code blocks match
// the editor exactly. Shiki is bundled OFFLINE via the fine-grained path:
// `shiki/core` + the pure-JS regex engine (no Oniguruma WASM) + only the
// language grammars we need + a hand-built Anysphere theme. No CDN, no runtime
// fetch. The highlighter is created once (async) and its SYNCHRONOUS
// `codeToHtml` is used in the markdown-it `highlight` callback, so a fenced
// block is highlighted once, on fence close, and rendering stays synchronous.
import { createHighlighterCore, type HighlighterCore, type ShikiTransformer } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import langBash from "@shikijs/langs/bash";
import langCss from "@shikijs/langs/css";
import langHtml from "@shikijs/langs/html";
import langJavascript from "@shikijs/langs/javascript";
import langJsx from "@shikijs/langs/jsx";
import langJson from "@shikijs/langs/json";
import langMarkdown from "@shikijs/langs/markdown";
import langPython from "@shikijs/langs/python";
import langRust from "@shikijs/langs/rust";
import langToml from "@shikijs/langs/toml";
import langTsx from "@shikijs/langs/tsx";
import langTypescript from "@shikijs/langs/typescript";
import langYaml from "@shikijs/langs/yaml";
import DOMPurify, { type Config } from "dompurify";
import MarkdownIt from "markdown-it";

import { ANYSPHERE_THEME_NAME, anyspherePalette, anysphereShikiTheme } from "./anysphereTheme";
import { type FrontmatterField, parseFrontmatter } from "./frontmatter";
import { stripHtmlComments } from "./markdownComments";

// Fenced-code info string (first word, lower-cased) to the canonical Shiki
// language name we loaded. Anything unlisted falls back to plain, escaped text -
// never unhighlighted raw HTML.
const LANG_ALIASES: Readonly<Record<string, string>> = {
  ts: "typescript",
  typescript: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "jsx",
  rust: "rust",
  rs: "rust",
  python: "python",
  py: "python",
  json: "json",
  jsonc: "json",
  css: "css",
  html: "html",
  htm: "html",
  markdown: "markdown",
  md: "markdown",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  console: "bash",
  toml: "toml",
  yaml: "yaml",
  yml: "yaml",
};

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

// Escapes the four characters that could otherwise open a tag or attribute, so
// code text can never inject markup even before sanitization.
function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char] ?? char);
}

// The first, lower-cased word of a fenced-code info string (the language id).
function languageOf(info: string): string {
  return info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

// The per-block copy button, injected as the first child of each `<pre>`. Its
// click is handled by `installCodeCopy` via delegation; the raw code is read
// back off the block's `<code>` text, so no code is duplicated into markup.
const COPY_BUTTON_HTML =
  '<button class="vibbi-chat-copy" type="button" aria-label="Copy code">Copy</button>';

// Adds the chat code-block class and the copy button to Shiki's `<pre>`. The
// class is set on the hast node; the button is spliced into the finalized HTML
// string (a fixed, trusted fragment) right after the opening tag.
const codeBlockTransformer: ShikiTransformer = {
  name: "vibbi-chat-code-block",
  pre(node) {
    this.addClassToHast(node, "vibbi-chat-code");
  },
  postprocess(html) {
    return html.replace(/^(<pre\b[^>]*>)/, `$1${COPY_BUTTON_HTML}`);
  },
};

let highlighter: HighlighterCore | null = null;
let highlighterPromise: Promise<HighlighterCore> | null = null;

// Creates the Shiki highlighter once from locally-bundled grammars, the JS
// regex engine (no WASM), and the Anysphere theme. Idempotent: repeated calls
// share one promise. Exposed so a test (or the panel) can await readiness;
// rendering itself stays synchronous once this resolves.
export function initHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = createHighlighterCore({
      themes: [anysphereShikiTheme],
      langs: [
        langTypescript,
        langTsx,
        langJavascript,
        langJsx,
        langRust,
        langPython,
        langJson,
        langCss,
        langHtml,
        langMarkdown,
        langBash,
        langToml,
        langYaml,
      ],
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    }).then((created) => {
      highlighter = created;
      return created;
    });
  }
  return highlighterPromise;
}

// Start initialization at module load so the highlighter is usually ready by
// the time the first assistant turn finalizes. A failed init must not surface as
// an unhandled rejection: log it once and let rendering fall back to plain,
// escaped code blocks (the shared promise means this runs at most once).
void initHighlighter().catch((error) => {
  console.warn("chat highlighter init failed", error);
});

// A code block with no highlighting (unknown language, or the highlighter not
// yet initialized): the same `<pre>`/copy-button shape Shiki emits, carrying
// the Anysphere background/foreground so it matches highlighted blocks.
function plainCodeBlock(code: string): string {
  return (
    `<pre class="shiki vibbi-chat-code" tabindex="0" ` +
    `style="background-color:${anyspherePalette.bg};color:${anyspherePalette.fg}">` +
    `${COPY_BUTTON_HTML}<code>${escapeHtml(code)}</code></pre>`
  );
}

// Highlights one fenced block to Shiki's `<pre><code><span style=...>` markup,
// or falls back to an escaped plain block. Synchronous: relies on the already
// created highlighter (grammars + theme preloaded), so it fits markdown-it's
// synchronous `highlight` callback and runs once per block on fence close.
function highlightToHtml(code: string, info: string): string {
  const lang = LANG_ALIASES[languageOf(info)];
  if (highlighter && lang) {
    return highlighter.codeToHtml(code, {
      lang,
      theme: ANYSPHERE_THEME_NAME,
      transformers: [codeBlockTransformer],
    });
  }
  return plainCodeBlock(code);
}

// markdown-it with raw HTML disabled (the primary defense) and fenced code run
// through the Shiki highlighter. The highlighter returns a full `<pre>` block,
// so markdown-it uses it verbatim. Autolinking is on; `breaks` is off so hard
// wraps in prose do not become spurious line breaks.
const md: MarkdownIt = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  highlight: (code, info): string => highlightToHtml(code, info),
});

// The tags and attributes the transcript is allowed to contain after rendering.
// Deliberately narrow: prose, lists, links, and code. `button` and `style` are
// permitted for the copy button and Shiki's inline token colours. DOMPurify does
// NOT parse CSS values, so `style` is further constrained by the
// `uponSanitizeAttribute` hook below to a color/font allow-list (see
// `isSafeStyle`); `type`, `tabindex`, and `aria-label` are likewise scoped by
// that hook to the single element each is needed on. `target`/`rel` are allowed
// so the link-hardening the streaming renderer applies is not stripped-then-read
// as a change by the finalized-DOM detector; the `afterSanitizeAttributes` hook
// still forces both to their safe values. DOMPurify strips scripts, event
// handlers, and `javascript:` URLs on its own.
const BASE_ALLOWED_TAGS: string[] = [
  "p", "br", "hr", "blockquote", "pre", "code", "span", "button",
  "strong", "em", "b", "i", "del", "s", "a",
  "ul", "ol", "li",
  "h1", "h2", "h3", "h4", "h5", "h6",
  "table", "thead", "tbody", "tr", "th", "td",
];
const BASE_ALLOWED_ATTR: string[] = [
  "href", "title", "class", "start", "style", "type", "aria-label", "tabindex",
  "target", "rel",
];

const SANITIZE_CONFIG: Config = {
  ALLOWED_TAGS: BASE_ALLOWED_TAGS,
  ALLOWED_ATTR: BASE_ALLOWED_ATTR,
  ALLOW_DATA_ATTR: false,
};

// A looser allow-list for the Markdown *document* preview (a trusted local file
// the user is editing), which additionally permits inline images. This is NOT
// used for chat (model output), where remote images are a tracking/exfil vector
// and stay stripped. Image sources are still subject to DOMPurify's URI checks
// (which block `javascript:`), and the preview resolves local sources to `data:`
// URIs so they load under the existing `img-src 'self' data: https:` CSP.
const DOCUMENT_SANITIZE_CONFIG: Config = {
  ALLOWED_TAGS: [...BASE_ALLOWED_TAGS, "img"],
  ALLOWED_ATTR: [...BASE_ALLOWED_ATTR, "src", "alt", "width", "height"],
  ALLOW_DATA_ATTR: false,
};

let hookInstalled = false;

// The inline CSS a token span (or the `<pre>`) may keep. Shiki emits token
// styling using only these properties: color / background-color (theme hex),
// font-style (italic|normal), font-weight (bold|normal), and text-decoration
// (underline / line-through). DOMPurify does not parse CSS, so this map IS the
// CSS filter: a property not listed here, or a value that does not match its
// pattern, fails validation and the whole `style` attribute is dropped.
const CSS_COLOR = /^#[0-9a-f]{3,8}$|^(?:rgb|rgba|hsl|hsla)\([0-9.,%/\s]+\)$/i;
const STYLE_PROPERTY_RULES: Readonly<Record<string, RegExp>> = {
  color: CSS_COLOR,
  "background-color": CSS_COLOR,
  "font-style": /^(?:italic|normal)$/,
  "font-weight": /^(?:normal|bold|\d{1,3})$/,
  "text-decoration": /^(?:none|normal|underline|line-through|overline)(?: (?:underline|line-through|overline))*$/,
};

// True only when every declaration in a `style` value is an allowed property
// with an allowed value. This rejects `url(...)`, `expression(...)`, CSS
// comments, `@import`, and any unlisted property, closing the CSS-injection
// vector while letting Shiki's token colours through.
function isSafeStyle(style: string): boolean {
  const declarations = style
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part !== "");
  if (declarations.length === 0) {
    return false;
  }
  return declarations.every((declaration) => {
    const colon = declaration.indexOf(":");
    if (colon === -1) {
      return false;
    }
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration.slice(colon + 1).trim().toLowerCase();
    const rule = STYLE_PROPERTY_RULES[property];
    return rule !== undefined && rule.test(value);
  });
}

// Installs the sanitizer hooks once, lazily (they need a live DOMPurify with a
// real `window`). One hook narrows the widened attributes to exactly what the
// code blocks need; the other hardens surviving links.
function ensureSanitizerHooks(): void {
  if (hookInstalled) {
    return;
  }
  // Constrain the widened attributes. `style` is limited to the color/font
  // allow-list; `type`, `tabindex`, and `aria-label` are each scoped to the one
  // element (the copy button or Shiki's `<pre>`) that legitimately needs them.
  DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
    switch (data.attrName) {
      case "style":
        data.keepAttr = isSafeStyle(data.attrValue);
        break;
      case "type":
        data.keepAttr = node.nodeName === "BUTTON" && data.attrValue === "button";
        break;
      case "tabindex":
        data.keepAttr = node.nodeName === "PRE" && data.attrValue === "0";
        break;
      case "aria-label":
        data.keepAttr = node.nodeName === "BUTTON";
        break;
      default:
        break;
    }
  });
  // Force every surviving link to open safely (new tab, no opener), so a model
  // cannot navigate the app webview or reach `window.opener`.
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.nodeName === "A") {
      node.setAttribute("target", "_blank");
      node.setAttribute("rel", "noopener noreferrer");
    }
  });
  hookInstalled = true;
}

// Sanitizes already-rendered HTML down to the allow-list above. Exposed so a
// test can assert that raw HTML / event handlers are stripped independent of
// the Markdown step.
export function sanitizeHtml(html: string): string {
  ensureSanitizerHooks();
  return DOMPurify.sanitize(html, SANITIZE_CONFIG) as string;
}

// Sanitizes rendered HTML for the trusted Markdown document preview, allowing
// inline images in addition to the chat allow-list. Exposed for the same
// test-boundary reason as `sanitizeHtml`.
export function sanitizeDocumentHtml(html: string): string {
  ensureSanitizerHooks();
  return DOMPurify.sanitize(html, DOCUMENT_SANITIZE_CONFIG) as string;
}

// Renders untrusted Markdown to safe HTML: markdown-it (no raw HTML) then
// DOMPurify. This is the only sanctioned way to display model output as markup.
export function renderMarkdown(source: string): string {
  return sanitizeHtml(md.render(source ?? ""));
}

// Same as `renderMarkdown`, but first awaits the highlighter so a turn that
// finalizes before init resolves is highlighted rather than left as plain
// escaped blocks. If init failed, this falls back to the same plain output
// `renderMarkdown` produces synchronously (the rejection is already logged
// once at module load, so it is swallowed here).
export async function renderMarkdownHighlighted(source: string): Promise<string> {
  try {
    await initHighlighter();
  } catch {
    // Highlighter unavailable: render plain, escaped code blocks.
  }
  return renderMarkdown(source);
}

// Same as `renderMarkdownHighlighted`, but for the trusted Markdown *document*
// preview: images survive sanitization. The preview still resolves local image
// sources to loadable `data:` URIs after this returns.
export async function renderMarkdownDocument(source: string): Promise<string> {
  try {
    await initHighlighter();
  } catch {
    // Highlighter unavailable: render plain, escaped code blocks.
  }
  // Render YAML frontmatter as a metadata table (GitHub-style) rather than
  // letting a `key: value` line before `---` become a giant setext heading.
  const { fields, body } = parseFrontmatter(source ?? "");
  // Hide HTML comments (kept inside code fences) the way a Markdown renderer
  // does; custom XML-like tags stay visible because raw HTML is off (escaped).
  const bodyHtml = md.render(stripHtmlComments(body));
  return sanitizeDocumentHtml(frontmatterTable(fields) + bodyHtml);
}

// Builds a GitHub-style metadata table from frontmatter fields, or an empty
// string when there are none. Keys and values are HTML-escaped before assembly
// (and the whole document is sanitized afterwards), so a value can never inject
// markup or break the table structure.
function frontmatterTable(fields: readonly FrontmatterField[]): string {
  if (fields.length === 0) {
    return "";
  }
  const rows = fields
    .map(
      (field) =>
        `<tr><th>${escapeHtml(field.key)}</th><td>${escapeHtml(field.value)}</td></tr>`,
    )
    .join("");
  return `<table class="vibbi-frontmatter"><tbody>${rows}</tbody></table>`;
}

// Highlights a SINGLE fenced block for the streaming path's fence-close upgrade,
// reusing the same Shiki highlighter and sanitizer as the finalized render. The
// live streaming DOM shows a code fence plain while it is still open; once the
// fence closes, the panel swaps in this trusted, sanitized `<pre>` (Shiki over
// the block's plain text, so it can never carry markup). `info` is the fence's
// language id (smd stores it as the `<code>` element's class). Awaits init so a
// block that closes before the highlighter is ready still upgrades once it is.
export async function highlightCodeBlock(code: string, info: string): Promise<string> {
  try {
    await initHighlighter();
  } catch {
    // Highlighter unavailable: fall back to the plain, escaped block.
  }
  return sanitizeHtml(highlightToHtml(code, info));
}
