// The CodeMirror view factory: turns an `EditorDocument` into a live
// `EditorView` mounted in a host element. This is the only editor module that
// touches the DOM, so it is deliberately kept out of the pure model and
// detection code (which stay unit testable). The panel renderer calls
// `createEditorView` on mount and `view.destroy()` on teardown; a view owns no
// resources beyond its own DOM subtree, so destroying it is a complete cleanup
// with no listeners or timers left behind.
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completeFromList,
  completionKeymap,
  type CompletionSource,
} from "@codemirror/autocomplete";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
} from "@codemirror/language";
import { EditorState, type Extension } from "@codemirror/state";
import {
  highlightSelectionMatches,
  search,
  searchKeymap,
} from "@codemirror/search";
import {
  EditorView,
  crosshairCursor,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  highlightTrailingWhitespace,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { indentationMarkers } from "@replit/codemirror-indentation-markers";

import { gitBlameExtension } from "./blame";
import { keywordCompletions } from "./completion";
import type { EditorDocument } from "./documents";
import { fontSizeField, wordWrapField } from "./editorSettings";
import { gitGutter } from "./gitGutter";
import { inlineAiExtension } from "./inlineAi";
import { languageLabel } from "./language";
import { languageExtension } from "./languageSupport";
import { minimap } from "./minimap";
import { selectAllOccurrencesKeymap } from "./multiSelect";
import { rainbowBrackets } from "./rainbowBrackets";
import { rulers } from "./rulers";
import { languageSnippets } from "./snippets";
import { darkTheme } from "./theme";
import { mirrorDocChange } from "./viewSync";

// Options for creating a view. `onChange` is called with the new full text
// whenever the document changes, so the caller can keep its model in step;
// omit it for a read-only-ish scratch view. `lspExtension`, when present,
// connects the view to a language server (completion, hover, diagnostics, go-to-
// definition); it replaces the built-in keyword/snippet autocomplete, since the
// server is the better completion source for that document.
export interface CreateEditorViewOptions {
  readonly onChange?: (content: string) => void;
  readonly lspExtension?: Extension;
  // Called with the primary cursor's 0-based (line, character) whenever the
  // selection or document changes, so the panel can update its breadcrumbs.
  readonly onCursorChange?: (line: number, character: number) => void;
}

// The editor's baseline extensions, matching a code editor's expected chrome:
// line numbers, folding, active-line highlight, history, bracket matching and
// closing, in-file search, autocomplete, and the standard keymaps (including
// Ctrl+F for search). Language and theme are layered on per document.
function baseExtensions(): Extension[] {
  return [
    // Git change bars, in their own gutter to the left of the line numbers.
    gitGutter(),
    // Current-line git blame annotation (GitLens-style), at the line's end.
    gitBlameExtension(),
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection(),
    crosshairCursor(),
    indentOnInput(),
    // Vertical indent guides (VS Code `editor.guides.indentation`, on by
    // default), with the active block highlighted. Colours are supplied by the
    // `--indent-marker-*` variables set in `theme.ts` from design tokens rather
    // than hard-coded in this config.
    indentationMarkers({ highlightActiveBlock: true }),
    bracketMatching(),
    rainbowBrackets(),
    closeBrackets(),
    highlightActiveLine(),
    // Show trailing whitespace (themed via `--editor-trailing-whitespace`).
    // Full `highlightWhitespace()` is intentionally omitted: it renders every
    // space/tab and is heavier than VS Code's default `renderWhitespace`.
    highlightTrailingWhitespace(),
    // Vertical column rulers, off by default (empty column list = VS Code
    // `editor.rulers: []`); wired so a column set is the only change needed.
    rulers(),
    // Right-docked minimap (VS Code `editor.minimap.enabled`, on by default).
    // Colours (viewport overlay, scroll shadow) come from `--editor-minimap-*`
    // tokens via `theme.ts`; the extension is defensive so this pre-1.0 dep
    // cannot take down the base editor.
    minimap(),
    highlightSelectionMatches(),
    search({ top: true }),
    selectAllOccurrencesKeymap(),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      // Drop CodeMirror's Mod-g / Shift-Mod-g (find next/prev): Ctrl+G is the
      // workbench's Go to Line (VS Code parity). Find next/prev remain on
      // F3 / Shift+F3, which VS Code uses too.
      ...searchKeymap.filter(
        (binding) => binding.key !== "Mod-g" && binding.key !== "Shift-Mod-g",
      ),
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
      indentWithTab,
    ]),
    // Word wrap lives in a compartment so "Toggle Word Wrap" can flip it on
    // every open editor at runtime; it seeds from the persisted setting.
    wordWrapField(),
    // Editor font size, likewise compartmentalized so it can change at runtime.
    fontSizeField(),
    // Inline AI ghost text (manual-trigger); Tab accepts, Escape dismisses.
    inlineAiExtension(),
  ];
}

// Creates and mounts an `EditorView` for `doc` inside `parent`. The view is
// seeded with the document's content and language, themed to match the shell,
// and given keyword/word autocomplete. Returns the view so the caller owns its
// lifetime; call `view.destroy()` to dispose it.
export function createEditorView(
  parent: HTMLElement,
  doc: EditorDocument,
  options: CreateEditorViewOptions = {},
): EditorView {
  const extensions: Extension[] = [...baseExtensions(), darkTheme];

  // Name the editable region for screen readers, so focusing an editor announces
  // which file and language it edits rather than a bare "edit text".
  extensions.push(
    EditorView.contentAttributes.of({
      "aria-label": `${doc.title}, ${languageLabel(doc.languageId)} editor`,
    }),
  );

  const language = languageExtension(doc.languageId);
  if (language) {
    extensions.push(language);
  }

  const { onChange, lspExtension, onCursorChange } = options;

  if (lspExtension) {
    // A language server owns this document's completions (via `languageData`),
    // hover, diagnostics, and jumps. Our `override` autocomplete would suppress
    // the server's source, so we defer to the LSP extension entirely here.
    extensions.push(lspExtension);
  } else {
    // Autocomplete draws from two sources: the language keyword/word completions
    // and the language's code snippets (empty for languages without a set). Both
    // are merged and filtered by CodeMirror against the token under the cursor.
    const snippets = languageSnippets(doc.languageId);
    const completionSources: CompletionSource[] = [
      keywordCompletions(doc.languageId),
    ];
    if (snippets.length > 0) {
      completionSources.push(completeFromList(snippets));
    }
    extensions.push(autocompletion({ override: completionSources }));
  }

  extensions.push(
    EditorView.updateListener.of((update) => {
      // Report cursor movement (and moves caused by edits) for the breadcrumbs.
      if (onCursorChange && (update.selectionSet || update.docChanged)) {
        const head = update.state.selection.main.head;
        const line = update.state.doc.lineAt(head);
        onCursorChange(line.number - 1, head - line.from);
      }
      if (!update.docChanged) {
        return;
      }
      onChange?.(update.state.doc.toString());
      // Mirror the edit into any other views of the same document (a split), so
      // the views never diverge. A no-op for an unsplit document.
      mirrorDocChange(doc.id, update);
    }),
  );

  return new EditorView({
    parent,
    state: EditorState.create({ doc: doc.content, extensions }),
  });
}

// Moves the cursor to (`line`, `column`) and scrolls it into view, centered.
// Both are 1-based (as reported by the search engine); they are clamped to the
// document so an out-of-range position lands on the nearest valid spot. Used to
// jump to a search result when its file is opened or re-focused.
export function revealPosition(
  view: EditorView,
  line: number,
  column: number,
): void {
  const { doc } = view.state;
  const targetLine = Math.min(Math.max(line, 1), doc.lines);
  const lineInfo = doc.line(targetLine);
  const offset = Math.max(column - 1, 0);
  const pos = Math.min(lineInfo.from + offset, lineInfo.to);
  view.dispatch({
    selection: { anchor: pos },
    effects: EditorView.scrollIntoView(pos, { y: "center" }),
    scrollIntoView: true,
  });
  view.focus();
}
