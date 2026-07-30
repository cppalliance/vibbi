// Pure language detection: maps a file name or path to a CodeMirror language
// id by its extension. This is the one place the editor decides "what language
// is this?", kept free of CodeMirror and DOM so it is unit testable and the
// mapping can be reused by the document store, the status bar, and anything
// else that needs a language label. Resolving the language to an actual
// CodeMirror extension lives in `languageSupport.ts`, which does touch the CM
// packages; keeping the two apart keeps this file pure.
import { basename } from "../services/path";

// The set of languages the editor understands. `plaintext` is the fallback for
// an unknown or missing extension: it is a real, selectable language, not an
// error state, so the union stays closed and callers switch exhaustively.
export type LanguageId =
  | "typescript"
  | "javascript"
  | "json"
  | "rust"
  | "html"
  | "css"
  | "markdown"
  | "python"
  | "plaintext";

// The fallback language for anything unrecognised.
export const DEFAULT_LANGUAGE: LanguageId = "plaintext";

// Extension (without the leading dot, lower-cased) to language id. Several
// extensions can map to one language (tsx -> typescript, mjs -> javascript).
const EXTENSION_TO_LANGUAGE: Readonly<Record<string, LanguageId>> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "json",
  rs: "rust",
  html: "html",
  htm: "html",
  css: "css",
  md: "markdown",
  markdown: "markdown",
  py: "python",
  pyi: "python",
};

// Returns the lower-cased extension of `pathOrName` without its dot, or the
// empty string when there is none. A leading-dot file with no other dot (e.g.
// ".gitignore") is treated as having no extension, matching editor convention.
export function extensionOf(pathOrName: string): string {
  const base = basename(pathOrName);
  const dot = base.lastIndexOf(".");
  if (dot <= 0) {
    return "";
  }
  return base.slice(dot + 1).toLowerCase();
}

// Detects the language of a file from its name or path by extension. Returns
// `plaintext` for an unknown or absent extension, so the result is always a
// usable language id.
export function detectLanguageId(pathOrName: string): LanguageId {
  const ext = extensionOf(pathOrName);
  return EXTENSION_TO_LANGUAGE[ext] ?? DEFAULT_LANGUAGE;
}

// A short human label for a language id, for the status bar and tab tooltips.
export function languageLabel(id: LanguageId): string {
  switch (id) {
    case "typescript":
      return "TypeScript";
    case "javascript":
      return "JavaScript";
    case "json":
      return "JSON";
    case "rust":
      return "Rust";
    case "html":
      return "HTML";
    case "css":
      return "CSS";
    case "markdown":
      return "Markdown";
    case "python":
      return "Python";
    case "plaintext":
      return "Plain Text";
  }
}
