// Quick-open service: the state behind the overlay surfaces (command palette,
// quick pick, quick input). At most one overlay is active at a time, held in a
// single signal. Callers open an overlay through the functions here; the
// QuickOverlay component renders whatever is active. Keeping the request object
// (not the component) in the signal lets any caller drive the same UI.
import { createSignal } from "solid-js";

import { fuzzyFilter } from "../commands/fuzzy";

// One selectable row in a quick pick.
export interface QuickPickItem {
  readonly id: string;
  readonly label: string;
  // Dimmed text after the label (e.g. a keybinding or category).
  readonly description?: string;
  // Second line of detail, shown smaller under the label.
  readonly detail?: string;
}

// A request to show a quick pick over `items`.
export interface QuickPickRequest<T extends QuickPickItem = QuickPickItem> {
  readonly kind: "pick";
  readonly items: readonly T[];
  readonly placeholder?: string;
  // Invoked with the chosen item when the user accepts a row.
  readonly onAccept: (item: T) => void;
  // Custom filter; defaults to fuzzy-matching the item label.
  readonly filter?: (items: readonly T[], query: string) => T[];
}

// A request to show a single-line text prompt.
export interface QuickInputRequest {
  readonly kind: "input";
  readonly placeholder?: string;
  readonly prompt?: string;
  readonly initialValue?: string;
  // Resolves with the entered text, or undefined when cancelled.
  readonly resolve: (value: string | undefined) => void;
}

// A request to show a modal confirmation with a confirm and a cancel action.
export interface QuickConfirmRequest {
  readonly kind: "confirm";
  // The primary question, e.g. "Are you sure you want to delete 'x.ts'?".
  readonly message: string;
  // Optional secondary line (e.g. "You can restore it from the Recycle Bin").
  readonly detail?: string;
  // The confirm button label (defaults to "OK").
  readonly confirmLabel?: string;
  // The cancel button label (defaults to "Cancel").
  readonly cancelLabel?: string;
  // Styles the confirm button as destructive when true.
  readonly danger?: boolean;
  // Resolves true when confirmed, false when cancelled/dismissed.
  readonly resolve: (confirmed: boolean) => void;
}

export type QuickRequest =
  | QuickPickRequest
  | QuickInputRequest
  | QuickConfirmRequest;

const [active, setActive] = createSignal<QuickRequest | null>(null);

// The currently active overlay request, or null when none is open.
export { active as activeQuickRequest };

// Closes whatever overlay is open.
export function closeQuickOpen(): void {
  setActive(null);
}

// Opens a quick pick. Any open overlay is replaced.
export function showQuickPick<T extends QuickPickItem>(
  request: Omit<QuickPickRequest<T>, "kind">,
): void {
  // T extends QuickPickItem, and the overlay only ever feeds items back from
  // `request.items` (all T), so widening the callbacks to the base item type is
  // sound. These are unavoidable variance casts, not an escape from validation.
  const onAccept = request.onAccept as (item: QuickPickItem) => void;
  const filter = request.filter as
    | ((items: readonly QuickPickItem[], query: string) => QuickPickItem[])
    | undefined;
  setActive({ ...request, kind: "pick", onAccept, filter });
}

// Opens a single-line input prompt and resolves with the entered text, or
// undefined if the user cancels (Esc). Reusable for any "ask the user for one
// string" flow.
export function showQuickInput(
  options: Omit<QuickInputRequest, "kind" | "resolve"> = {},
): Promise<string | undefined> {
  return new Promise((resolve) => {
    setActive({ ...options, kind: "input", resolve });
  });
}

// Opens a modal confirmation and resolves true when the user confirms, false
// when they cancel or dismiss it (Esc / backdrop). Reusable for any "are you
// sure?" flow (e.g. deleting a file), replacing an OS-native dialog with the
// app's own styled overlay so it looks like the rest of the workbench.
export function showConfirm(
  options: Omit<QuickConfirmRequest, "kind" | "resolve">,
): Promise<boolean> {
  return new Promise((resolve) => {
    setActive({ ...options, kind: "confirm", resolve });
  });
}

// The default quick-pick filter: fuzzy match on the item label.
export function defaultPickFilter<T extends QuickPickItem>(
  items: readonly T[],
  query: string,
): T[] {
  return fuzzyFilter(items, query, (item) => item.label);
}
