// The editor's git gutter change bars: a thin colored marker in a dedicated
// gutter for each line that is added, modified, or deleted relative to the
// file's git HEAD, matching VS Code / Cursor. The change set is computed by the
// backend (see services/git.ts) and pushed in through a state effect; the field
// turns it into gutter markers and remaps them across edits so they stay put
// until the next (debounced) recompute.
import { RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import type { Extension } from "@codemirror/state";
import { EditorView, GutterMarker, gutter } from "@codemirror/view";

import type { GitChangeKind, GitLineChange } from "../services/git";
import { gitDiff } from "../services/git";

// Expands change runs into a per-line kind map (1-based line -> kind). Added and
// modified runs cover their whole inclusive span; a deleted run marks its single
// adjacent line. When runs overlap a line, a later change wins (modified and
// deleted, both signalling a real edit, are reported as distinct hunks so this
// is rare). Pure, so the mapping is unit-testable without an editor.
export function expandGitChanges(
  changes: readonly GitLineChange[],
): Map<number, GitChangeKind> {
  const perLine = new Map<number, GitChangeKind>();
  for (const change of changes) {
    for (let line = change.start; line <= change.end; line += 1) {
      perLine.set(line, change.kind);
    }
  }
  return perLine;
}

// A gutter marker for one changed line, carrying its kind so the DOM node gets
// the matching class (coloured by CSS). `eq` lets CodeMirror reuse a marker
// when the kind is unchanged.
class ChangeMarker extends GutterMarker {
  private readonly kind: GitChangeKind;

  constructor(kind: GitChangeKind) {
    super();
    this.kind = kind;
  }

  override eq(other: ChangeMarker): boolean {
    return this.kind === other.kind;
  }

  override toDOM(): Node {
    const bar = document.createElement("div");
    bar.className = `cm-git-change cm-git-${this.kind}`;
    return bar;
  }
}

// Pushes a new change set for the current document.
const setGitChanges = StateEffect.define<readonly GitLineChange[]>();

// Builds the gutter marker set for `changes` against `state`'s document, in
// line order (a RangeSetBuilder requires ascending positions). Out-of-range
// lines (a stale change set after a shrink) are skipped.
function buildMarkers(
  state: EditorView["state"],
  changes: readonly GitLineChange[],
): RangeSet<GutterMarker> {
  const perLine = expandGitChanges(changes);
  const builder = new RangeSetBuilder<GutterMarker>();
  const lines = [...perLine.keys()].sort((a, b) => a - b);
  for (const line of lines) {
    if (line < 1 || line > state.doc.lines) {
      continue;
    }
    const kind = perLine.get(line);
    if (kind) {
      const from = state.doc.line(line).from;
      builder.add(from, from, new ChangeMarker(kind));
    }
  }
  return builder.finish();
}

// Holds the current gutter markers. A `setGitChanges` effect rebuilds them from
// the new change set; any other transaction remaps the existing markers through
// the document changes, so they track edits until the next recompute.
const gitChangeField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return RangeSet.empty;
  },
  update(markers, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setGitChanges)) {
        return buildMarkers(tr.state, effect.value);
      }
    }
    return markers.map(tr.changes);
  },
});

// The git-gutter extension: the change-set field plus a dedicated gutter that
// renders its markers to the left of the line-number gutter.
export function gitGutter(): Extension {
  return [
    gitChangeField,
    gutter({
      class: "cm-git-gutter",
      markers: (view) => view.state.field(gitChangeField),
    }),
  ];
}

// Recomputes the diff for `path` from the view's current text and updates the
// gutter. Errors are swallowed by the service, yielding an empty gutter.
export async function refreshGitGutter(view: EditorView, path: string): Promise<void> {
  const changes = await gitDiff(path, view.state.doc.toString());
  view.dispatch({ effects: setGitChanges.of(changes) });
}
