// Resolves a `LanguageId` to the CodeMirror language extension that provides
// its parser and syntax highlighting. This is the boundary where the pure
// language id (from `language.ts`) meets the CodeMirror `@codemirror/lang-*`
// packages, so it is kept separate from the detection logic: detection stays
// unit testable without CodeMirror, and this file holds all the CM imports.
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import type { Extension } from "@codemirror/state";

import type { LanguageId } from "./language";

// The keyword sets the completion source offers per language (see
// `completion.ts`). Exposed here because language identity and its keyword
// vocabulary belong together; the completion module reads this map.
export const LANGUAGE_KEYWORDS: Readonly<Record<LanguageId, readonly string[]>> = {
  typescript: [
    "const", "let", "var", "function", "class", "interface", "type", "enum",
    "return", "if", "else", "for", "while", "switch", "case", "break",
    "continue", "import", "export", "from", "async", "await", "extends",
    "implements", "public", "private", "readonly", "new", "this", "void",
  ],
  javascript: [
    "const", "let", "var", "function", "class", "return", "if", "else",
    "for", "while", "switch", "case", "break", "continue", "import", "export",
    "from", "async", "await", "extends", "new", "this", "typeof",
  ],
  json: [],
  rust: [
    "fn", "let", "mut", "const", "struct", "enum", "trait", "impl", "pub",
    "use", "mod", "match", "if", "else", "for", "while", "loop", "return",
    "self", "Self", "async", "await", "move", "ref", "where", "dyn", "as",
  ],
  html: ["html", "head", "body", "div", "span", "script", "style", "link"],
  css: [
    "color", "background", "margin", "padding", "border", "display", "flex",
    "grid", "position", "width", "height", "font", "align-items",
    "justify-content",
  ],
  markdown: [],
  python: [
    "def", "class", "return", "if", "elif", "else", "for", "while", "import",
    "from", "as", "with", "try", "except", "finally", "raise", "lambda",
    "async", "await", "yield", "self", "None", "True", "False",
  ],
  plaintext: [],
};

// Returns the CodeMirror language extension for `id`, or null for plain text
// (which needs no parser). A null result means "no language layer", not an
// error - the view simply omits the extension.
export function languageExtension(id: LanguageId): Extension | null {
  switch (id) {
    case "typescript":
      return javascript({ typescript: true, jsx: true });
    case "javascript":
      return javascript({ jsx: true });
    case "json":
      return json();
    case "rust":
      return rust();
    case "html":
      return html();
    case "css":
      return css();
    case "markdown":
      return markdown();
    case "python":
      return python();
    case "plaintext":
      return null;
  }
}
