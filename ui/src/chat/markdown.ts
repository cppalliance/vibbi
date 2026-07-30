// Renders assistant Markdown to SAFE HTML for the transcript. Model output is
// untrusted, so this is the one boundary where it becomes DOM: markdown-it
// turns Markdown into HTML with raw HTML disabled (so any `<script>`/`onerror=`
// in the source is emitted as text, not markup), and DOMPurify then sanitizes
// the result as defense in depth. Nothing else in the app inserts model HTML.
//
// Fenced code is highlighted with the same CodeMirror/Lezer parsers the editor
// uses: the code is tokenized to class-tagged spans (`classHighlighter`) that
// chat.css colours with the Anysphere palette. Highlighting emits only
// `<span class>` around escaped text, which survives sanitization unchanged.
import { classHighlighter, highlightCode } from "@lezer/highlight";
import { cssLanguage } from "@codemirror/lang-css";
import { htmlLanguage } from "@codemirror/lang-html";
import {
  javascriptLanguage,
  jsxLanguage,
  tsxLanguage,
  typescriptLanguage,
} from "@codemirror/lang-javascript";
import { jsonLanguage } from "@codemirror/lang-json";
import { pythonLanguage } from "@codemirror/lang-python";
import { rustLanguage } from "@codemirror/lang-rust";
import DOMPurify, { type Config } from "dompurify";
import MarkdownIt from "markdown-it";

// A Lezer parser, as exposed by each `@codemirror/lang-*` language. Typed off a
// concrete parser to avoid a direct dependency on `@lezer/common`.
type LezerParser = typeof javascriptLanguage.parser;

// Fenced-code info string (first word, lower-cased) to a Lezer parser. Anything
// unlisted falls back to plain, escaped text - never unhighlighted raw HTML.
const PARSERS: Readonly<Record<string, LezerParser>> = {
  js: javascriptLanguage.parser,
  javascript: javascriptLanguage.parser,
  mjs: javascriptLanguage.parser,
  cjs: javascriptLanguage.parser,
  jsx: jsxLanguage.parser,
  ts: typescriptLanguage.parser,
  typescript: typescriptLanguage.parser,
  tsx: tsxLanguage.parser,
  rust: rustLanguage.parser,
  rs: rustLanguage.parser,
  python: pythonLanguage.parser,
  py: pythonLanguage.parser,
  json: jsonLanguage.parser,
  css: cssLanguage.parser,
  html: htmlLanguage.parser,
  htm: htmlLanguage.parser,
};

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

// Escapes the five characters that could otherwise open a tag or attribute, so
// code text can never inject markup even before sanitization.
function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char] ?? char);
}

// The first, lower-cased word of a fenced-code info string (the language id).
function languageOf(info: string): string {
  return info.trim().split(/\s+/)[0]?.toLowerCase() ?? "";
}

// Tokenizes `code` with the language's Lezer parser into class-tagged spans of
// escaped text. Returns escaped plain text when the language is unknown.
function highlightToHtml(code: string, info: string): string {
  const parser = PARSERS[languageOf(info)];
  if (!parser) {
    return escapeHtml(code);
  }
  const tree = parser.parse(code);
  let out = "";
  highlightCode(
    code,
    tree,
    classHighlighter,
    (text, classes) => {
      out += classes
        ? `<span class="${classes}">${escapeHtml(text)}</span>`
        : escapeHtml(text);
    },
    () => {
      out += "\n";
    },
  );
  return out;
}

// markdown-it with raw HTML disabled (the primary defense) and fenced code run
// through the Lezer highlighter. Autolinking is on; `breaks` is off so hard
// wraps in prose do not become spurious line breaks.
const md: MarkdownIt = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: false,
  highlight: (code, info): string => {
    const lang = languageOf(info);
    const cls = lang ? ` class="language-${escapeHtml(lang)}"` : "";
    return `<pre class="vibbi-chat-code"><code${cls}>${highlightToHtml(code, info)}</code></pre>`;
  },
});

// The tags and attributes the transcript is allowed to contain after rendering.
// Deliberately narrow: prose, lists, links, and code - no media, no forms, no
// styles, no ids.
const SANITIZE_CONFIG: Config = {
  ALLOWED_TAGS: [
    "p", "br", "hr", "blockquote", "pre", "code", "span",
    "strong", "em", "b", "i", "del", "s", "a",
    "ul", "ol", "li",
    "h1", "h2", "h3", "h4", "h5", "h6",
    "table", "thead", "tbody", "tr", "th", "td",
  ],
  ALLOWED_ATTR: ["href", "title", "class", "start"],
  ALLOW_DATA_ATTR: false,
};

let hookInstalled = false;

// Forces every surviving link to open safely (new tab, no opener), so a model
// cannot navigate the app webview or reach `window.opener`. Installed once,
// lazily, since it needs a live DOMPurify (a real `window`).
function ensureLinkHardening(): void {
  if (hookInstalled) {
    return;
  }
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
    if (node.tagName === "A") {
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
  ensureLinkHardening();
  return DOMPurify.sanitize(html, SANITIZE_CONFIG) as string;
}

// Renders untrusted Markdown to safe HTML: markdown-it (no raw HTML) then
// DOMPurify. This is the only sanctioned way to display model output as markup.
export function renderMarkdown(source: string): string {
  return sanitizeHtml(md.render(source ?? ""));
}
