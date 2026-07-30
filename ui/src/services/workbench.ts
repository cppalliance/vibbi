// Workbench chrome state shared across components and commands. Only the two
// pieces of shell state that a command needs to toggle live here as
// module-scoped signals - an idiomatic Solid pattern for cross-component state
// that keeps the reactive surface small (no context provider, no store object).
import { createSignal } from "solid-js";

// The activity-bar views the side bar can show. The closed set lives here with
// the state it types, so the signal and every `showView` caller cannot drift
// onto an unknown view id.
export const VIEW_IDS = ["explorer", "search", "scm", "run"] as const;
export type ViewId = (typeof VIEW_IDS)[number];

// Whether the primary side bar is visible.
const [sideBarOpen, setSideBarOpen] = createSignal(true);
// Which activity-bar view is selected.
const [activeView, setActiveView] = createSignal<ViewId>("explorer");

export { sideBarOpen, activeView };

// Flips the side bar between shown and hidden.
export function toggleSideBar(): void {
  setSideBarOpen((open) => !open);
}

// Shows the side bar and selects `view`. Used by the activity bar.
export function showView(view: ViewId): void {
  setActiveView(view);
  setSideBarOpen(true);
}
