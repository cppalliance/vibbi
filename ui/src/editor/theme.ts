// The editor's dark theme, built to match the shell chrome (see shell.css) so
// the CodeMirror surface reads as part of the same window rather than a bolted
// on control. Two pieces: an `EditorView.theme` for the chrome (background,
// gutters, selection, cursor) keyed off the same palette values the shell uses,
// and a `HighlightStyle` mapping lezer highlight tags to colours for syntax.
// Exported as a single extension array so a view just spreads it in.
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

// Palette mirrored from shell.css so the editor and the frame share one look.
// Duplicated as constants (not read from CSS variables) because CodeMirror's
// theme wants concrete colour strings at construction time.
const BG = "#1e1e1e";
const FG = "#cccccc";
const CARET = "#aeafad";
const SELECTION = "#264f78";
const GUTTER_FG = "#858585";
const ACTIVE_LINE = "#2a2a2a";
const PANEL_BG = "#252526";
const BORDER = "#454545";
const MATCH_BG = "#515c6a";

const chrome = EditorView.theme(
  {
    "&": {
      color: FG,
      backgroundColor: BG,
      height: "100%",
    },
    ".cm-scroller": {
      fontFamily:
        "var(--mono, 'Cascadia Code', 'Consolas', 'Menlo', monospace)",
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
      backgroundColor: ACTIVE_LINE,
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
      backgroundColor: "#3c3c3c",
      border: `1px solid ${BORDER}`,
      color: FG,
    },
    ".cm-button": {
      backgroundColor: "#0e639c",
      border: "none",
      color: "#ffffff",
      borderRadius: "3px",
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

// Syntax colours. A compact, VS Code-flavoured palette; tags not listed inherit
// the default foreground.
const highlight = HighlightStyle.define([
  { tag: [t.comment, t.lineComment, t.blockComment], color: "#6a9955", fontStyle: "italic" },
  { tag: [t.keyword, t.moduleKeyword, t.controlKeyword], color: "#569cd6" },
  { tag: [t.string, t.special(t.string)], color: "#ce9178" },
  { tag: [t.number, t.bool, t.null], color: "#b5cea8" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#dcdcaa" },
  { tag: [t.typeName, t.className, t.namespace], color: "#4ec9b0" },
  { tag: [t.propertyName, t.attributeName], color: "#9cdcfe" },
  { tag: [t.variableName], color: "#9cdcfe" },
  { tag: [t.operator, t.punctuation, t.bracket], color: "#d4d4d4" },
  { tag: [t.tagName], color: "#569cd6" },
  { tag: [t.heading], color: "#569cd6", fontWeight: "bold" },
  { tag: [t.link, t.url], color: "#4ec9b0", textDecoration: "underline" },
  { tag: [t.invalid], color: "#f14c4c" },
]);

// The complete dark-theme extension: chrome plus syntax highlighting. Spread
// into a view's extension list.
export const darkTheme = [chrome, syntaxHighlighting(highlight)];
