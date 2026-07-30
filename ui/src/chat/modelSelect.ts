// The chat model list and the pure logic for the model dropdown. Kept separate
// from the panel's DOM (see `panel.ts`) so the "which models, in what order"
// decision is a single, testable concern.

// A curated model list for the selector. The persisted model is merged in so
// the current selection is always present even if it is not one of these.
export const DEFAULT_MODEL = "claude-opus-4-6";

const MODEL_OPTIONS: readonly string[] = [
  DEFAULT_MODEL,
  "claude-sonnet-4-5",
  "claude-haiku-4-5",
];

// The ordered model list to show, guaranteeing `selected` is present: the
// curated list as-is when it already contains the selection, otherwise the
// selection prepended so the current choice is never missing from the dropdown.
export function modelOptionsFor(selected: string): readonly string[] {
  return MODEL_OPTIONS.includes(selected)
    ? [...MODEL_OPTIONS]
    : [selected, ...MODEL_OPTIONS];
}
