// Bracket-pair colorization ("rainbow brackets"), the Cursor / VS Code default
// where matched bracket pairs are tinted by their nesting depth so deeply
// nested code stays readable. This is orthogonal to `bracketMatching()` (which
// only highlights the single pair under the caret): here every bracket in the
// visible viewport is coloured by depth.
//
// The file has two halves that are deliberately kept apart:
//   1. A PURE, DOM-free depth model (`extractBracketTokens`,
//      `computeBracketDepths`) that turns a string or a list of bracket tokens
//      into per-bracket depths. This is the unit-tested core; it has no
//      CodeMirror or browser dependency.
//   2. A thin CodeMirror `ViewPlugin` (`rainbowBrackets`) that feeds the pure
//      model with the bracket tokens found in the visible ranges only and emits
//      depth-classed mark decorations. Colours live in `tokens.css` and are
//      wired through `theme.ts`; this module only ever emits class names.
import { syntaxTree } from "@codemirror/language";
import {
  RangeSetBuilder,
  type EditorState,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  ViewPlugin,
  type DecorationSet,
  type EditorView,
  type ViewUpdate,
} from "@codemirror/view";

// The three bracket kinds, open -> close. Only these characters participate;
// anything else in the document is ignored by the scanner.
const BRACKET_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
];
const OPEN_TO_CLOSE: ReadonlyMap<string, string> = new Map(BRACKET_PAIRS);
const OPEN_BRACKETS: ReadonlySet<string> = new Set(
  BRACKET_PAIRS.map(([open]) => open),
);
const CLOSE_BRACKETS: ReadonlySet<string> = new Set(
  BRACKET_PAIRS.map(([, close]) => close),
);

// How many depth colours cycle before repeating. VS Code's default palette is
// three (gold / orchid / light-blue); this extends to six so deeper nesting
// gets a distinct hue before wrapping. Kept in sync with the
// `.cm-bracket-depth-0..N` rules in `theme.ts` and the `--editor-bracket-*`
// tokens in `tokens.css`.
export const RAINBOW_BRACKET_COLOR_COUNT = 6;

// A bracket character located in the document: its absolute offset and the
// character itself. This is the input shape the pure depth model accepts when
// callers want to supply tokens directly instead of a raw string.
export interface BracketToken {
  readonly pos: number;
  readonly char: string;
}

// A bracket with its resolved nesting depth. `depth` is the pair's nesting
// level (outermost is 0) and drives the colour cycle; `unexpected` marks a
// bracket that could not be matched (a stray closer, or a closer whose type
// does not match the innermost opener), mirroring VS Code's
// `editorBracketHighlight.unexpectedBracket.foreground`.
export interface BracketDepth {
  readonly pos: number;
  readonly char: string;
  readonly depth: number;
  readonly unexpected: boolean;
}

// Extracts the bracket characters from `text`, in order, as tokens. `baseOffset`
// is added to each index so a caller scanning a slice of a larger document gets
// absolute positions back; it defaults to 0 for the pure/string case.
export function extractBracketTokens(
  text: string,
  baseOffset = 0,
): BracketToken[] {
  const tokens: BracketToken[] = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text.charAt(index);
    if (OPEN_BRACKETS.has(char) || CLOSE_BRACKETS.has(char)) {
      tokens.push({ pos: baseOffset + index, char });
    }
  }
  return tokens;
}

// Assigns a nesting depth to every bracket in `input` (a raw string or a
// pre-extracted token list). Openers take the current depth then increase it;
// a closer matches the innermost opener of the same kind and takes that pair's
// depth. `initialDepth` seeds the count for callers that scan only a slice of a
// larger document (brackets opened above the slice); a closer that runs past
// the seed with nothing left to match is flagged `unexpected`, as is a closer
// whose kind does not match the innermost opener. The function is pure and
// DOM-free so it can be unit-tested without an `EditorView`.
export function computeBracketDepths(
  input: string | readonly BracketToken[],
  initialDepth = 0,
): BracketDepth[] {
  const tokens = typeof input === "string" ? extractBracketTokens(input) : input;
  const openStack: Array<{ readonly char: string; readonly depth: number }> = [];
  let outerDepth = Math.max(0, initialDepth);
  const result: BracketDepth[] = [];
  for (const token of tokens) {
    if (OPEN_BRACKETS.has(token.char)) {
      const depth = outerDepth + openStack.length;
      result.push({ pos: token.pos, char: token.char, depth, unexpected: false });
      openStack.push({ char: token.char, depth });
      continue;
    }
    const top = openStack[openStack.length - 1];
    if (top !== undefined && OPEN_TO_CLOSE.get(top.char) === token.char) {
      openStack.pop();
      result.push({
        pos: token.pos,
        char: token.char,
        depth: top.depth,
        unexpected: false,
      });
    } else if (top === undefined && outerDepth > 0) {
      outerDepth -= 1;
      result.push({
        pos: token.pos,
        char: token.char,
        depth: outerDepth,
        unexpected: false,
      });
    } else {
      result.push({ pos: token.pos, char: token.char, depth: 0, unexpected: true });
    }
  }
  return result;
}

// The net number of brackets left open by `input` (openers minus the closers
// that matched them): the nesting depth a bracket appearing immediately after
// `input` would sit at. It runs `computeBracketDepths` - the single source of
// truth for the count - so a viewport seed derived from a document prefix and
// the render of the visible range can never disagree about the depth. Stray or
// mismatched closers (flagged `unexpected`) leave the count unchanged, exactly
// as the render ignores them.
export function netUnclosedDepth(
  input: string | readonly BracketToken[],
): number {
  let open = 0;
  let matchedClose = 0;
  for (const bracket of computeBracketDepths(input)) {
    if (bracket.unexpected) {
      continue;
    }
    if (OPEN_BRACKETS.has(bracket.char)) {
      open += 1;
    } else {
      matchedClose += 1;
    }
  }
  return open - matchedClose;
}

// Syntax-tree node kinds whose bracket characters must NOT be colorized: a
// paren inside a string literal or a comment is text, not a real delimiter.
// Names cover the common lezer grammars vibbi ships (JS/TS, Python, Rust, CSS,
// HTML, JSON, Markdown).
const NON_CODE_NODE_NAMES: ReadonlySet<string> = new Set([
  "String",
  "TemplateString",
  "FString",
  "FormatString",
  "Comment",
  "LineComment",
  "BlockComment",
]);

// True when `pos` sits inside a string or comment per the syntax tree, so its
// bracket character should be left uncoloured. Plain-text documents have no
// such nodes, so this is always false there and every bracket is coloured.
function isInNonCodeNode(state: EditorState, pos: number): boolean {
  const inner = syntaxTree(state).resolveInner(pos, 1);
  for (let node: typeof inner | null = inner; node; node = node.parent) {
    if (NON_CODE_NODE_NAMES.has(node.type.name)) {
      return true;
    }
  }
  return false;
}

// The nesting depth used to seed a visible range that begins inside nested
// code: the net number of brackets still open at `pos`, counted from the
// document start with the SAME extraction, matching rules, and string/comment
// exclusion the render pass uses (`extractBracketTokens` + `isInNonCodeNode` +
// `netUnclosedDepth`). Seeding from the true prefix count keeps a bracket pair
// crossing the top of the viewport on the exact colour a full-document scan
// would give it, instead of inferring depth from syntax-tree node shapes (which
// under-counted inline pairs like `a[b]` and over-counted nodes that merely
// begin and end with a pair like `(a) + (b)`).
//
// PERFORMANCE: this scans the document prefix [0, pos). It runs only when the
// decorations rebuild (docChanged / viewportChanged, the existing trigger),
// never on a bare cursor move, and only over the prefix before the visible
// range rather than the whole document. On a very large document a viewport
// near the end still costs one prefix pass per rebuild; an incremental bracket
// tree (as VS Code maintains) would avoid that, but that is out of scope here.
function seedDepthAt(state: EditorState, pos: number): number {
  if (pos <= 0) {
    return 0;
  }
  const prefixTokens = extractBracketTokens(
    state.doc.sliceString(0, pos),
  ).filter((token) => !isInNonCodeNode(state, token.pos));
  return netUnclosedDepth(prefixTokens);
}

// One reusable mark decoration per depth colour plus the unexpected mark. These
// carry only CSS class names; the actual colours are resolved by `theme.ts`
// against the `--editor-bracket-*` tokens.
const DEPTH_MARKS: readonly Decoration[] = Array.from(
  { length: RAINBOW_BRACKET_COLOR_COUNT },
  (_unused, index) => Decoration.mark({ class: `cm-bracket-depth-${index}` }),
);
const UNEXPECTED_MARK: Decoration = Decoration.mark({
  class: "cm-bracket-unexpected",
});

function markForBracket(bracket: BracketDepth): Decoration {
  if (bracket.unexpected) {
    return UNEXPECTED_MARK;
  }
  // `depth` is always >= 0, so `index` lands in [0, RAINBOW_BRACKET_COLOR_COUNT)
  // and DEPTH_MARKS (built with exactly that many entries) always has a mark.
  // The undefined branch is unreachable at runtime; it exists only because
  // `noUncheckedIndexedAccess` types the lookup as possibly-undefined, and
  // throwing (rather than falling back to the unexpected mark, which would
  // silently mis-colour a valid pair) surfaces any future invariant break.
  const index = bracket.depth % RAINBOW_BRACKET_COLOR_COUNT;
  const mark = DEPTH_MARKS[index];
  if (mark === undefined) {
    throw new Error(`rainbow bracket depth mark missing for index ${index}`);
  }
  return mark;
}

// Builds the depth-classed decorations for the currently visible ranges only.
// Each range is scanned independently, seeded with the depth of the brackets
// that enclose its start, so no full-document scan happens on edit or scroll.
function buildBracketDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { state } = view;
  for (const { from, to } of view.visibleRanges) {
    const tokens = extractBracketTokens(
      state.doc.sliceString(from, to),
      from,
    ).filter((token) => !isInNonCodeNode(state, token.pos));
    if (tokens.length === 0) {
      continue;
    }
    const seed = seedDepthAt(state, from);
    for (const bracket of computeBracketDepths(tokens, seed)) {
      builder.add(bracket.pos, bracket.pos + 1, markForBracket(bracket));
    }
  }
  return builder.finish();
}

// The rainbow-bracket view plugin: maintains depth-coloured decorations for the
// visible viewport and refreshes them when the document or the viewport
// (scroll/resize) changes.
const rainbowBracketPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildBracketDecorations(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildBracketDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

// Bracket-pair colorization extension. Add it alongside `bracketMatching()`;
// the two are complementary (matching highlights the caret's pair, this colours
// every visible pair by depth).
export function rainbowBrackets(): Extension {
  return rainbowBracketPlugin;
}
