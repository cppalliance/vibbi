// Current-line git blame: a dimmed annotation at the end of the cursor's line
// showing who last changed it and when (GitLens-style). The blame hunks are
// computed by the backend (against committed history) and pushed in through a
// state effect; a view plugin renders the annotation for whichever line the
// cursor is on, updating as the cursor moves.
//
// Blame is against the committed file, so while a buffer has unsaved edits the
// mapping can drift until it is saved and re-blamed - acceptable for an
// at-a-glance annotation.
import { StateEffect, StateField, type Extension } from "@codemirror/state";
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from "@codemirror/view";

import type { GitBlameHunk } from "../services/git";
import { gitBlame } from "../services/git";

// Formats a Unix-seconds timestamp as a coarse relative time ("just now",
// "3 days ago", ...). Pure, with an injectable `nowMs` for testing. A future
// timestamp (clock skew) reads as "just now".
export function relativeTime(seconds: number, nowMs: number = Date.now()): string {
  const deltaSeconds = Math.max(0, Math.round(nowMs / 1000 - seconds));
  const units: readonly [limit: number, secs: number, label: string][] = [
    [60, 1, "second"],
    [3600, 60, "minute"],
    [86_400, 3600, "hour"],
    [2_592_000, 86_400, "day"],
    [31_536_000, 2_592_000, "month"],
    [Number.POSITIVE_INFINITY, 31_536_000, "year"],
  ];
  if (deltaSeconds < 30) {
    return "just now";
  }
  for (const [limit, secs, label] of units) {
    if (deltaSeconds < limit) {
      const value = Math.max(1, Math.floor(deltaSeconds / secs));
      return `${value} ${label}${value === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

// The blame hunk covering a 1-based line, or undefined when none does (a line
// beyond the committed content, e.g. freshly added and unsaved).
export function blameForLine(
  hunks: readonly GitBlameHunk[],
  line: number,
): GitBlameHunk | undefined {
  return hunks.find(
    (hunk) => hunk.start_line <= line && line < hunk.start_line + hunk.line_count,
  );
}

// The annotation text for a hunk: "Author, N days ago - summary".
function annotationText(hunk: GitBlameHunk): string {
  const summary = hunk.summary ? ` \u2022 ${hunk.summary}` : "";
  return `${hunk.author}, ${relativeTime(hunk.time)}${summary}`;
}

// Pushes a new set of blame hunks for the current document.
const setBlame = StateEffect.define<readonly GitBlameHunk[]>();

// Holds the current blame hunks; a `setBlame` effect replaces them, and they
// otherwise persist across edits (the annotation just re-targets the new line).
const blameField = StateField.define<readonly GitBlameHunk[]>({
  create() {
    return [];
  },
  update(hunks, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setBlame)) {
        return effect.value;
      }
    }
    return hunks;
  },
});

// The end-of-line annotation widget.
class BlameWidget extends WidgetType {
  private readonly text: string;

  constructor(text: string) {
    super();
    this.text = text;
  }

  override eq(other: BlameWidget): boolean {
    return other.text === this.text;
  }

  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-blame-annotation";
    span.textContent = this.text;
    return span;
  }
}

// Builds the (at most one) annotation decoration for the cursor's line.
function buildDecorations(view: EditorView): DecorationSet {
  const hunks = view.state.field(blameField);
  if (hunks.length === 0) {
    return Decoration.none;
  }
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  const hunk = blameForLine(hunks, line.number);
  if (!hunk) {
    return Decoration.none;
  }
  const widget = Decoration.widget({
    widget: new BlameWidget(annotationText(hunk)),
    side: 1,
  });
  return Decoration.set([widget.range(line.to)]);
}

const blamePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }

    update(update: ViewUpdate): void {
      const blameChanged = update.transactions.some((tr) =>
        tr.effects.some((effect) => effect.is(setBlame)),
      );
      if (update.docChanged || update.selectionSet || blameChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

// The current-line blame extension: the hunk store plus the annotating plugin.
export function gitBlameExtension(): Extension {
  return [blameField, blamePlugin];
}

// Recomputes the blame for `path` and updates the annotation. Errors are
// swallowed by the service, yielding no annotation.
export async function refreshBlame(view: EditorView, path: string): Promise<void> {
  const hunks = await gitBlame(path);
  view.dispatch({ effects: setBlame.of(hunks) });
}
