// Inline AI completion (ghost text). On demand (Alt+\ / command), this asks the
// backend for a fill-in-the-middle suggestion at the cursor and shows it as
// dimmed ghost text after the caret; Tab accepts it, Escape (or any edit)
// dismisses it. Manual-trigger by design: the completion is a real model call,
// so it fires only when the user asks, not on every keystroke.
//
// The suggestion lives in a StateField (cleared automatically on any edit) and
// renders through a widget decoration. Tab is bound at high precedence so it
// accepts a pending suggestion but falls through to normal indentation when
// there is none.
import { type Extension, Prec, StateEffect, StateField } from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from "@codemirror/view";

import { commands } from "../bindings";
import { inlineAiAuto } from "./editorSettings";
import { docIdForView } from "./viewSync";
import { activeEditorView, documents } from "../services/editor";
import { notifyError } from "../services/notifications";

// How long the editor sits idle after a keystroke before auto-triggering a
// completion (when auto mode is on).
const AUTO_TRIGGER_DELAY = 600;

// How much surrounding text to send as context, bounded so a huge file does not
// blow up the request.
const MAX_PREFIX = 4000;
const MAX_SUFFIX = 2000;

// A pending suggestion: the text to insert and the document offset it sits at.
interface Suggestion {
  readonly text: string;
  readonly pos: number;
}

const setInlineSuggestion = StateEffect.define<Suggestion>();
const clearInlineSuggestion = StateEffect.define<null>();

// The dimmed ghost-text widget shown after the caret. `white-space: pre` (via
// the CSS class) preserves newlines for a multi-line suggestion.
class GhostTextWidget extends WidgetType {
  readonly text: string;

  constructor(text: string) {
    super();
    this.text = text;
  }

  eq(other: GhostTextWidget): boolean {
    return other.text === this.text;
  }

  toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-ghost-text";
    span.textContent = this.text;
    return span;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

// Holds the current suggestion, or null. Any document change clears it (the
// suggestion was computed for the old text); the effects set or clear it.
const inlineSuggestionField = StateField.define<Suggestion | null>({
  create: () => null,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setInlineSuggestion)) {
        return effect.value;
      }
      if (effect.is(clearInlineSuggestion)) {
        return null;
      }
    }
    return tr.docChanged ? null : value;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (suggestion): DecorationSet =>
      suggestion
        ? Decoration.set([
            Decoration.widget({
              widget: new GhostTextWidget(suggestion.text),
              side: 1,
            }).range(suggestion.pos),
          ])
        : Decoration.none,
    ),
});

// Accepts the pending suggestion: inserts its text and clears it. Returns false
// when there is none, so Tab falls through to indentation.
function acceptInlineSuggestion(view: EditorView): boolean {
  const suggestion = view.state.field(inlineSuggestionField, false);
  if (!suggestion) {
    return false;
  }
  view.dispatch({
    changes: { from: suggestion.pos, insert: suggestion.text },
    selection: { anchor: suggestion.pos + suggestion.text.length },
    effects: clearInlineSuggestion.of(null),
  });
  return true;
}

// Dismisses the pending suggestion. Returns false when there is none, so Escape
// keeps its other behaviors.
function dismissInlineSuggestion(view: EditorView): boolean {
  if (!view.state.field(inlineSuggestionField, false)) {
    return false;
  }
  view.dispatch({ effects: clearInlineSuggestion.of(null) });
  return true;
}

// Whether a document change should schedule an auto completion: auto mode is on,
// the change was real typing/deletion, and no suggestion is already showing.
// Pure so the decision is unit-testable without a live editor.
export function shouldAutoTrigger(
  autoEnabled: boolean,
  typed: boolean,
  hasSuggestion: boolean,
): boolean {
  return autoEnabled && typed && !hasSuggestion;
}

// Auto-trigger plugin: when auto mode is on, a typing pause schedules a
// completion for the editor being typed in, unless one is already showing.
const autoTriggerPlugin = ViewPlugin.fromClass(
  class {
    private timer: number | undefined;

    update(update: ViewUpdate): void {
      if (!update.docChanged) {
        return;
      }
      // Only on actual typing/deletion, never a programmatic or mirrored change.
      const typed = update.transactions.some(
        (tr) => tr.isUserEvent("input") || tr.isUserEvent("delete"),
      );
      const hasSuggestion =
        update.view.state.field(inlineSuggestionField, false) !== null;
      if (!shouldAutoTrigger(inlineAiAuto(), typed, hasSuggestion)) {
        return;
      }
      const { view } = update;
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(
        () => void requestCompletion(view),
        AUTO_TRIGGER_DELAY,
      );
    }

    destroy(): void {
      window.clearTimeout(this.timer);
    }
  },
);

// The editor extension enabling inline AI ghost text.
export function inlineAiExtension(): Extension {
  return [
    inlineSuggestionField,
    autoTriggerPlugin,
    // High precedence so Tab accepts a suggestion before `indentWithTab` runs.
    Prec.highest(
      keymap.of([
        { key: "Tab", run: acceptInlineSuggestion },
        { key: "Escape", run: dismissInlineSuggestion },
      ]),
    ),
  ];
}

// Requests an inline completion for the active editor's cursor. Invoked by the
// "Trigger Inline Completion" command (Alt+\).
export async function triggerInlineCompletion(): Promise<void> {
  const view = activeEditorView();
  if (view) {
    await requestCompletion(view);
  }
}

// Requests a completion for `view`'s cursor and, if one comes back and the
// surrounding context has not changed, shows it as ghost text. A failure is
// surfaced once. Shared by the manual command and the auto-trigger plugin.
async function requestCompletion(view: EditorView): Promise<void> {
  const head = view.state.selection.main.head;
  const { doc } = view.state;
  const prefix = doc.sliceString(Math.max(0, head - MAX_PREFIX), head);
  const suffix = doc.sliceString(head, Math.min(doc.length, head + MAX_SUFFIX));
  // Resolve the language from *this* view's document (not the active one), so an
  // auto-trigger in a background split still sends the right language.
  const docId = docIdForView(view);
  const language =
    (docId ? documents.get(docId)?.languageId : undefined) ?? "plaintext";

  try {
    const text = await commands.aiComplete(prefix, suffix, language);
    if (text === "") {
      return;
    }
    // Only show it if the cursor and the surrounding context are unchanged since
    // the request. Comparing the prefix text (not just the document length)
    // rejects an edit-then-different-edit that happens to leave the length and
    // caret where they were, so a stale suggestion never lands at the wrong place.
    const current = view.state;
    if (current.selection.main.head !== head) {
      return;
    }
    const currentPrefix = current.doc.sliceString(Math.max(0, head - MAX_PREFIX), head);
    if (currentPrefix !== prefix) {
      return;
    }
    view.dispatch({ effects: setInlineSuggestion.of({ text, pos: head }) });
  } catch (error) {
    notifyError(typeof error === "string" ? error : "Inline completion failed");
  }
}
