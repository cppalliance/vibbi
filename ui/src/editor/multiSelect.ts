// "Select all occurrences" for the editor: the VS Code / Cursor Ctrl+Shift+L
// behaviour, which CodeMirror 6 has no built-in for. The occurrence scan is a
// pure function over the document text plus a query string, so it is DOM-free
// and unit-testable without a live `EditorView`; the `Command` and keymap wrap
// it to read the current selection and apply the resulting multi-selection.
import { EditorSelection, Prec, type Extension } from "@codemirror/state";
import { keymap, type Command } from "@codemirror/view";

// A half-open match range in document offsets: text from `from` up to (but not
// including) `to`. Mirrors the shape CodeMirror selection ranges use.
export interface OccurrenceRange {
  readonly from: number;
  readonly to: number;
}

// Every non-overlapping occurrence of `query` in `docText`, left to right, as
// {from,to} ranges. Case-sensitive, whole-string match of the query, matching
// VS Code's default "select all occurrences of selection". An empty query (the
// no-selection case) yields no ranges. Advancing past each full match keeps the
// results non-overlapping, so adjacent copies ("aa" in "aaaa") each count once
// and an overlapping tail ("aa" in "aaa") yields a single match.
export function findOccurrences(
  docText: string,
  query: string,
): OccurrenceRange[] {
  if (query.length === 0) {
    return [];
  }
  const ranges: OccurrenceRange[] = [];
  let index = docText.indexOf(query);
  while (index !== -1) {
    ranges.push({ from: index, to: index + query.length });
    index = docText.indexOf(query, index + query.length);
  }
  return ranges;
}

// Selects every occurrence of the current selection's text. With an empty
// selection it falls back to the word under the caret (VS Code parity). Returns
// false (a no-op the keymap lets fall through) when there is nothing to match.
export const selectAllOccurrences: Command = (view): boolean => {
  const { state } = view;
  const main = state.selection.main;
  let query: string;
  if (main.empty) {
    const word = state.wordAt(main.head);
    if (!word) {
      return false;
    }
    query = state.sliceDoc(word.from, word.to);
  } else {
    query = state.sliceDoc(main.from, main.to);
  }
  const ranges = findOccurrences(state.doc.toString(), query);
  if (ranges.length === 0) {
    return false;
  }
  view.dispatch({
    selection: EditorSelection.create(
      ranges.map((range) => EditorSelection.range(range.from, range.to)),
    ),
    scrollIntoView: true,
  });
  return true;
};

// Keymap binding Ctrl/Cmd+Shift+L to `selectAllOccurrences`, at high precedence
// so it wins over any lower-precedence binding on the same chord.
export function selectAllOccurrencesKeymap(): Extension {
  return Prec.high(
    keymap.of([{ key: "Mod-Shift-l", run: selectAllOccurrences }]),
  );
}
