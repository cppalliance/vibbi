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
  background: "#181818", // --bg-content (editor.background)
  foreground: "#D6D6DD", // base foreground (--base / editor.foreground)
  accent: "#228DF2", // --accent (Cursor blue, button/badge)
  accentHover: "#359DFF", // --accent-hover
  onAccent: "#E6E6ED", // --on-accent (button.foreground)
} as const;

// Chrome palette for the CodeMirror theme, sourced from `anysphereBase` (the
// shared base) plus the low-alpha derivations the editor needs.
const BG = anysphereBase.background;
const FG = anysphereBase.foreground;
const CARET = anysphereBase.foreground; // editorCursor.foreground #d6d6dd
const SELECTION = "#163761"; // --selection-bg (editor.selectionBackground)
const GUTTER_FG = "#535353"; // editorLineNumber.foreground
const ACTIVE_LINE = "rgba(214, 214, 221, 0.04)"; // --surface-wash
const ACTIVE_LINE_GUTTER = "rgba(214, 214, 221, 0.07)";
const PANEL_BG = "#181818"; // --bg-chrome (flat chrome)
const BORDER = "#383838"; // --border-subtle (solid chrome border)
const INPUT_BG = "#212121"; // input.background
const MATCH_BG = "rgba(34, 141, 242, 0.24)"; // accent-tinted search hit
const ACCENT = anysphereBase.accent;
const ON_ACCENT = anysphereBase.onAccent;

// The Anysphere syntax palette. Pure data, no CodeMirror/DOM dependency, so a
// unit test can assert the mapping without a browser. Values are the plan's
// "Cursor Dark Anysphere" syntax colours.
export const anysphereSyntax = {
  comment: "#6D6D6D", // italic
  keyword: "#83D6C5", // keywords, storage, atoms (teal)
  string: "#E394DC", // strings (pink)
  number: "#EBC88D", // numbers, booleans, null
  function: "#EBC88D",
  type: "#EFB080", // types and classes
  variable: "#D6D6DD", // params and variable definitions
  property: "#AA9BF5", // properties (lavender)
  punctuation: "#D6D6DD",
  heading: "#D6D6DD",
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
      // Feed the indentation-markers plugin its colours from design tokens
      // (it reads these CSS variables), so the guide palette stays
      // token-driven instead of hard-coded in the extension config.
      "--indent-marker-bg-color": "var(--editor-indent-guide)",
      "--indent-marker-active-bg-color": "var(--editor-indent-guide-active)",
    },
    ".cm-scroller": {
      fontFamily: "var(--vibbi-font-mono)",
      lineHeight: "1.5",
      // Disable JetBrains Mono's coding ligatures so a sequence like `<!--` or
      // `=>` shows as its literal characters, matching Cursor/VS Code's default
      // (`editor.fontLigatures: false`) - the buffer is unchanged either way.
      fontVariantLigatures: "none",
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
    // Trailing whitespace from `highlightTrailingWhitespace()`, filled faintly
    // so it reads as "there is trailing space here" without being noisy.
    ".cm-trailingSpace": {
      backgroundColor: "var(--editor-trailing-whitespace)",
    },
    // Vertical column rulers from `rulers.ts`; the plugin sets each line's
    // position and height, the token supplies the colour.
    ".cm-ruler": {
      borderLeft: "1px solid var(--editor-ruler)",
    },
    // Minimap (from `@replit/codemirror-minimap`): the canvas paints document
    // text using the syntax colours above, so only the chrome is themed here.
    // The draggable viewport overlay and the scroll-edge shadow resolve to the
    // `--editor-minimap-*` tokens; `!important` overrides the package's own
    // hard-coded greys without forking it.
    ".cm-minimap-overlay-container .cm-minimap-overlay": {
      background: "var(--editor-minimap-overlay) !important",
    },
    ".cm-minimap-box-shadow": {
      boxShadow: "12px 0 20px 5px var(--editor-minimap-shadow) !important",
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
    // Bracket-pair colorization (rainbow brackets): depth classes emitted by
    // `rainbowBrackets.ts` resolve to the `--editor-bracket-*` tokens so the
    // palette stays token-driven and theme-switchable.
    ".cm-bracket-depth-0": { color: "var(--editor-bracket-1)" },
    ".cm-bracket-depth-1": { color: "var(--editor-bracket-2)" },
    ".cm-bracket-depth-2": { color: "var(--editor-bracket-3)" },
    ".cm-bracket-depth-3": { color: "var(--editor-bracket-4)" },
    ".cm-bracket-depth-4": { color: "var(--editor-bracket-5)" },
    ".cm-bracket-depth-5": { color: "var(--editor-bracket-6)" },
    ".cm-bracket-unexpected": {
      color: "var(--editor-bracket-unexpected)",
      fontWeight: "bold",
    },
    // Caret-adjacent matched pair from `bracketMatching()`, themed to tokens.
    "&.cm-focused .cm-matchingBracket, .cm-matchingBracket": {
      backgroundColor: "var(--editor-bracket-match-bg)",
      outline: "1px solid var(--editor-bracket-match-border)",
    },
    ".cm-nonmatchingBracket": {
      color: "var(--editor-bracket-unexpected)",
    },
    ".cm-searchMatch": {
      backgroundColor: MATCH_BG,
      outline: `1px solid ${BORDER}`,
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: SELECTION,
    },
    ".cm-selectionMatch": {
      backgroundColor: MATCH_BG,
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
