// The editor's dark theme, built to match the shell chrome (see tokens.css) so
// the CodeMirror surface reads as part of the same window rather than a bolted
// on control. Three pieces: a pure `anysphereSyntax` colour map (Cursor's Dark
// Anysphere palette, importable and DOM-free so it can be unit-tested), a
// `highlightSpec` wiring lezer highlight tags onto those colours, and an
// `EditorView.theme` for the chrome (background, gutters, selection, cursor).
// Exported as a single extension array so a view just spreads it in.
import {
  HighlightStyle,
  syntaxHighlighting,
  type TagStyle,
} from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { Tag, tags as t } from "@lezer/highlight";

// The Anysphere chrome base colours (background, foreground, accent), from the
// spec in tokens.css. Pure data and DOM-free so both the editor chrome below
// and the terminal panel can consume the SAME concrete strings; xterm and
// CodeMirror each need colour values at construction time, not CSS variables,
// so this is the single non-CSS source that keeps them in step with
// `--bg-content` / `--base` / `--accent`.
export const anysphereBase = {
  background: "#181818", // --bg-content
  foreground: "#E4E4E4", // near-white base (--base)
  accent: "#81A1C1", // --accent
  accentHover: "#87A6C4", // --accent-hover
  onAccent: "#191C22", // --on-accent
} as const;

// Chrome palette for the CodeMirror theme, sourced from `anysphereBase` (the
// shared base) plus the low-alpha derivations the editor needs.
const BG = anysphereBase.background;
const FG = anysphereBase.foreground;
const CARET = anysphereBase.foreground;
const SELECTION = "rgba(228, 228, 228, 0.12)"; // --selection-bg
const GUTTER_FG = "rgba(228, 228, 228, 0.37)"; // dim, like --text-placeholder
const ACTIVE_LINE = "rgba(228, 228, 228, 0.04)"; // --surface-wash
const ACTIVE_LINE_GUTTER = "rgba(228, 228, 228, 0.07)"; // --hover-bg
const PANEL_BG = "#141414"; // --bg-chrome
const BORDER = "rgba(228, 228, 228, 0.07)"; // --border-subtle
const INPUT_BG = "rgba(228, 228, 228, 0.04)";
const MATCH_BG = "rgba(129, 161, 193, 0.24)"; // accent-tinted search hit
const ACCENT = anysphereBase.accent;
const ON_ACCENT = anysphereBase.onAccent;

// The Anysphere syntax palette. Pure data, no CodeMirror/DOM dependency, so a
// unit test can assert the mapping without a browser. Values are the plan's
// "Cursor Dark Anysphere" syntax colours.
export const anysphereSyntax = {
  comment: "#6D6D6D",
  keyword: "#AAA0FA", // keywords, constants, atoms
  string: "#A8CC7C",
  number: "#F8C762", // numbers and storage
  function: "#EBC88D",
  type: "#82D2CE",
  variable: "#EFB080", // params and variable definitions
  property: "#D6D6DD",
  punctuation: "#D6D6DD",
  heading: "#EBC88D",
  link: "#82D2CE",
  invalid: "#E34671",
} as const;

// The highlight spec: lezer tags mapped onto the Anysphere palette. Exported so
// a test can verify the tag -> colour wiring; also fed to `HighlightStyle`.
export const highlightSpec: readonly TagStyle[] = [
  {
    tag: [t.comment, t.lineComment, t.blockComment],
    color: anysphereSyntax.comment,
    fontStyle: "italic",
  },
  {
    tag: [
      t.keyword,
      t.moduleKeyword,
      t.controlKeyword,
      t.operatorKeyword,
      t.definitionKeyword,
      t.modifier,
      t.atom,
      t.self,
      t.constant(t.variableName),
    ],
    color: anysphereSyntax.keyword,
  },
  { tag: [t.string, t.special(t.string)], color: anysphereSyntax.string },
  { tag: [t.number, t.bool, t.null], color: anysphereSyntax.number },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName)],
    color: anysphereSyntax.function,
  },
  {
    tag: [t.typeName, t.className, t.namespace],
    color: anysphereSyntax.type,
  },
  {
    tag: [t.definition(t.variableName), t.variableName],
    color: anysphereSyntax.variable,
  },
  {
    tag: [t.propertyName, t.attributeName],
    color: anysphereSyntax.property,
  },
  {
    tag: [t.operator, t.punctuation, t.bracket, t.separator, t.derefOperator],
    color: anysphereSyntax.punctuation,
  },
  { tag: [t.tagName], color: anysphereSyntax.type },
  { tag: [t.heading], color: anysphereSyntax.heading, fontWeight: "bold" },
  {
    tag: [t.link, t.url],
    color: anysphereSyntax.link,
    textDecoration: "underline",
  },
  { tag: [t.invalid], color: anysphereSyntax.invalid },
];

// Resolves the colour a given lezer tag maps to in `highlightSpec`, or
// undefined when the tag is not styled. Pure lookup for tests and reuse; tags
// not listed inherit the editor foreground at render time.
export function colorForTag(tag: Tag): string | undefined {
  for (const style of highlightSpec) {
    const styled = Array.isArray(style.tag) ? style.tag : [style.tag];
    if (styled.includes(tag)) {
      return style.color;
    }
  }
  return undefined;
}

const chrome = EditorView.theme(
  {
    "&": {
      color: FG,
      backgroundColor: BG,
      height: "100%",
    },
    ".cm-scroller": {
      fontFamily: "var(--vibbi-font-mono)",
      lineHeight: "1.5",
    },
    ".cm-content": {
      caretColor: CARET,
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: CARET,
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
      {
        backgroundColor: SELECTION,
      },
    ".cm-activeLine": {
      backgroundColor: ACTIVE_LINE,
    },
    ".cm-gutters": {
      backgroundColor: BG,
      color: GUTTER_FG,
      border: "none",
    },
    ".cm-activeLineGutter": {
      backgroundColor: ACTIVE_LINE_GUTTER,
      color: FG,
    },
    ".cm-searchMatch": {
      backgroundColor: MATCH_BG,
      outline: `1px solid ${BORDER}`,
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: SELECTION,
    },
    ".cm-panels": {
      backgroundColor: PANEL_BG,
      color: FG,
    },
    ".cm-panels.cm-panels-top": {
      borderBottom: `1px solid ${BORDER}`,
    },
    ".cm-panels.cm-panels-bottom": {
      borderTop: `1px solid ${BORDER}`,
    },
    ".cm-textfield": {
      backgroundColor: INPUT_BG,
      border: `1px solid ${BORDER}`,
      color: FG,
    },
    ".cm-button": {
      backgroundColor: ACCENT,
      border: "none",
      color: ON_ACCENT,
      borderRadius: "6px",
    },
    ".cm-tooltip": {
      backgroundColor: PANEL_BG,
      border: `1px solid ${BORDER}`,
      color: FG,
    },
    ".cm-tooltip-autocomplete ul li[aria-selected]": {
      backgroundColor: SELECTION,
      color: FG,
    },
  },
  { dark: true },
);

const highlight = HighlightStyle.define([...highlightSpec]);

// The complete dark-theme extension: chrome plus syntax highlighting. Spread
// into a view's extension list.
export const darkTheme = [chrome, syntaxHighlighting(highlight)];
