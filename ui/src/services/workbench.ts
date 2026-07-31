// Workbench chrome state shared across components and commands. Only the two
// pieces of shell state that a command needs to toggle live here as
// module-scoped signals - an idiomatic Solid pattern for cross-component state
// that keeps the reactive surface small (no context provider, no store object).
import { createSignal } from "solid-js";

import { focusSidebar, setBottomPanelVisible, setSidebarVisible } from "./dock";

// The activity-bar views the side bar can show. The closed set lives here with
// the state it types, so the signal and every `showView` caller cannot drift
// onto an unknown view id.
export const VIEW_IDS = ["explorer", "search", "scm", "outline", "run"] as const;
export type ViewId = (typeof VIEW_IDS)[number];

// Human-readable label per view, shown in the activity-bar tooltips and the
// side-bar header. Typed as a total Record so adding a view id without a label
// is a compile error - one source of truth, no drift with VIEW_IDS.
export const VIEW_LABELS: Record<ViewId, string> = {
  explorer: "Explorer",
  search: "Search",
  scm: "Source Control",
  outline: "Outline",
  run: "Run and Debug",
};

// The label for a view. Used by the activity bar and the side-bar header.
export function viewLabel(view: ViewId): string {
  return VIEW_LABELS[view];
}

// Whether the primary side bar is visible.
const [sideBarOpen, setSideBarOpen] = createSignal(true);
// Which activity-bar view is selected.
const [activeView, setActiveView] = createSignal<ViewId>("explorer");
// Whether the status bar and activity bar chrome are shown (VS Code lets both
// be hidden). The bottom panel's visibility lives in the dock (it is a Dockview
// group), toggled via `toggleBottomPanel`.
const [statusBarVisible, setStatusBarVisible] = createSignal(true);
const [activityBarVisible, setActivityBarVisible] = createSignal(true);

export { sideBarOpen, activeView, statusBarVisible, activityBarVisible };

// Flips the side bar between shown and hidden. `sideBarOpen` stays the source of
// truth for the activity-bar active indicator; the dock call hides/shows the
// docked side bar non-destructively (its width and Explorer state survive).
export function toggleSideBar(): void {
  const next = !sideBarOpen();
  setSideBarOpen(next);
  setSidebarVisible(next);
}

// Shows the side bar and selects `view`. Used by the activity bar: it reveals
// and focuses the docked side bar so clicking an icon always brings it forward.
export function showView(view: ViewId): void {
  setActiveView(view);
  setSideBarOpen(true);
  setSidebarVisible(true);
  focusSidebar();
}

// The bottom panel (terminal / problems / output) visibility, mirrored here so
// the command's active state is reactive while the dock owns the real group.
const [panelOpen, setPanelOpen] = createSignal(true);
export { panelOpen };

// Toggles the bottom panel group (VS Code's Ctrl+J).
export function toggleBottomPanel(): void {
  const next = !panelOpen();
  setPanelOpen(next);
  setBottomPanelVisible(next);
}

// Toggles the status bar chrome.
export function toggleStatusBar(): void {
  setStatusBarVisible((visible) => !visible);
}

// Toggles the activity bar chrome.
export function toggleActivityBar(): void {
  setActivityBarVisible((visible) => !visible);
}
