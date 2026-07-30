// The chat transcript's code-highlighting theme, built from the same Cursor
// "Dark Anysphere" palette the editor uses (see editor/theme.ts) so fenced code
// blocks in chat read identically to the editor surface. This is a plain
// TextMate/VS Code theme object handed to Shiki's fine-grained highlighter; it
// is pure data (no DOM, no CodeMirror) so it can be imported and unit-tested
// without a browser, and it keeps the chat path free of the editor's CodeMirror
// dependencies.
//
// The colours are duplicated as concrete strings (rather than imported from
// editor/theme.ts) on purpose: that module pulls in CodeMirror at the top
// level, and the whole point of the chat path is to not bundle CodeMirror.
//
// SINGLE SOURCE OF TRUTH: `anysphereBase` + `anysphereSyntax` in
// editor/theme.ts. These hex MUST be kept identical to that file; only the
// bundling boundary forces the duplication. When tweaking the palette, edit
// editor/theme.ts and mirror the exact values here.
import type { ThemeRegistrationRaw } from "shiki/core";

// The Anysphere palette. Background/foreground match `--bg-content` / the base
// foreground (#d6d6dd); the syntax colours are the real Cursor Dark Anysphere
// roles, identical to `anysphereSyntax` in editor/theme.ts.
export const anyspherePalette = {
  bg: "#181818",
  fg: "#D6D6DD",
  comment: "#6D6D6D",
  keyword: "#83D6C5", // keywords, storage, language constants (teal)
  string: "#E394DC", // strings (pink)
  number: "#EBC88D", // numbers, booleans, null
  function: "#EBC88D",
  type: "#EFB080", // types and classes
  variable: "#D6D6DD", // parameters and variable definitions
  property: "#AA9BF5", // properties (lavender)
  punctuation: "#D6D6DD",
  heading: "#D6D6DD",
  link: "#82D2CE",
  invalid: "#E34671",
} as const;

// The Shiki theme name referenced by `codeToHtml({ theme })`.
export const ANYSPHERE_THEME_NAME = "anysphere-dark";

// The TextMate scope -> palette mapping. Shiki resolves each token by its most
// specific matching scope, so more specific scopes (e.g. `storage.type.class`)
// can override broader ones (e.g. `storage.type`) regardless of order.
export const anysphereShikiTheme: ThemeRegistrationRaw = {
  name: ANYSPHERE_THEME_NAME,
  type: "dark",
  colors: {
    "editor.background": anyspherePalette.bg,
    "editor.foreground": anyspherePalette.fg,
  },
  bg: anyspherePalette.bg,
  fg: anyspherePalette.fg,
  settings: [
    { settings: { foreground: anyspherePalette.fg, background: anyspherePalette.bg } },
    {
      scope: ["comment", "punctuation.definition.comment", "string.comment"],
      settings: { foreground: anyspherePalette.comment, fontStyle: "italic" },
    },
    {
      scope: [
        "string",
        "string.quoted",
        "string.template",
        "constant.other.symbol",
        "meta.attribute-selector",
      ],
      settings: { foreground: anyspherePalette.string },
    },
    {
      scope: [
        "constant.numeric",
        "constant.language.boolean",
        "constant.language.null",
        "constant.language.undefined",
        "keyword.other.unit",
      ],
      settings: { foreground: anyspherePalette.number },
    },
    {
      scope: [
        "keyword",
        "keyword.control",
        "keyword.operator.new",
        "keyword.operator.expression",
        "keyword.operator.logical",
        "storage.type",
        "storage.modifier",
        "variable.language.this",
        "variable.language.self",
        "constant.language",
        "keyword.control.import",
      ],
      settings: { foreground: anyspherePalette.keyword },
    },
    {
      scope: [
        "entity.name.function",
        "support.function",
        "meta.function-call.generic",
        "entity.name.function.call",
      ],
      settings: { foreground: anyspherePalette.function },
    },
    {
      scope: [
        "entity.name.type",
        "entity.name.class",
        "support.class",
        "support.type",
        "support.type.primitive",
        "entity.name.namespace",
        "entity.name.tag",
        "storage.type.class",
        "entity.other.inherited-class",
      ],
      settings: { foreground: anyspherePalette.type },
    },
    {
      scope: [
        "variable",
        "variable.parameter",
        "variable.other",
        "meta.definition.variable",
        "entity.name.variable",
      ],
      settings: { foreground: anyspherePalette.variable },
    },
    {
      scope: [
        "punctuation",
        "meta.brace",
        "punctuation.separator",
        "punctuation.terminator",
      ],
      settings: { foreground: anyspherePalette.punctuation },
    },
    {
      scope: [
        "variable.other.property",
        "meta.object-literal.key",
        "support.type.property-name",
        "entity.other.attribute-name",
      ],
      settings: { foreground: anyspherePalette.property },
    },
    {
      scope: ["markup.heading", "entity.name.section"],
      settings: { foreground: anyspherePalette.heading, fontStyle: "bold" },
    },
    {
      scope: ["markup.underline.link", "string.other.link"],
      settings: { foreground: anyspherePalette.link, fontStyle: "underline" },
    },
    {
      scope: ["invalid", "invalid.illegal"],
      settings: { foreground: anyspherePalette.invalid },
    },
  ],
};
