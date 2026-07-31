// Identity and pure logic for the dockable Primary Side Bar panel. The side bar
// now lives inside the Dockview grid (so it gets a real resize sash), which
// means three call sites must agree on its panel id, its initial width, and how
// it is added: the default-layout builder, the restore reconcile in Dock.tsx,
// and the component registration in panels.ts. Keeping that agreement here -
// separate from the Solid content in SideBar.tsx - avoids drift and keeps each
// pure decision unit-testable without a live dock.
import type { DockviewApi } from "dockview-core";

import type { ViewId } from "../services/workbench";

// The singleton panel id, also used as the component name Dockview dispatches on.
export const SIDEBAR_PANEL_ID = "sidebar";

// The side bar's initial docked width in CSS pixels (VS Code defaults ~240-300;
// 240 matches the plan's target).
export const SIDEBAR_INITIAL_WIDTH = 240;

// The side bar's minimum docked width in CSS pixels. Enough for the horizontal
// activity-bar strip (6 icons ~34px each) so narrowing the side bar can never
// clip an icon off-screen. Applied as a Dockview group constraint.
export const SIDEBAR_MIN_WIDTH = 180;

// Which body the side bar renders for a given activity-bar view. Views without a
// real implementation yet ("run") fall back to a placeholder.
export type SideBarViewKind =
  | "explorer"
  | "search"
  | "scm"
  | "outline"
  | "placeholder";

// Maps an activity-bar view to the body the side bar should render. Pure so the
// selection is testable without mounting the component.
export function sideBarViewKind(view: ViewId): SideBarViewKind {
  if (view === "explorer") {
    return "explorer";
  }
  if (view === "search") {
    return "search";
  }
  if (view === "scm") {
    return "scm";
  }
  if (view === "outline") {
    return "outline";
  }
  return "placeholder";
}

// What the activity bar does when a view icon is clicked. Clicking the already
// active view while the side bar is open collapses it (VS Code behavior); any
// other click shows that view. Pure so the decision is testable without the
// dock or a webview.
export type ActivityBarClick = "collapse" | "show";

// The activity-bar click decision. `clicked` is the icon pressed, `active` the
// currently selected view, `open` whether the side bar is visible.
export function activityBarClick(
  clicked: ViewId,
  active: ViewId,
  open: boolean,
): ActivityBarClick {
  return clicked === active && open ? "collapse" : "show";
}

// Whether a restored layout is missing the side bar panel and therefore needs it
// added. `buildDefaultLayout` only runs on a first run, so a returning user with
// a persisted layout (saved before the side bar was dockable) would otherwise
// lose it entirely; the reconcile in Dock.tsx uses this after `fromJSON`.
export function needsSidebarPanel(panelIds: readonly string[]): boolean {
  return !panelIds.includes(SIDEBAR_PANEL_ID);
}

// Docks the side bar to the left edge of the whole grid at its initial width.
// `direction: "left"` with no reference panel is dockview's AbsolutePosition
// form (left of everything), so the arrangement is sidebar | editors | panel.
// The group tab is hidden right after: Cursor's side bar has no Dockview-style
// tab, and hiding it also removes the close affordance (the side bar is only
// toggled by Ctrl+B / an activity-bar icon, never closed by a tab x).
export function addSidebarPanel(api: DockviewApi): void {
  api.addPanel({
    id: SIDEBAR_PANEL_ID,
    component: SIDEBAR_PANEL_ID,
    title: "Explorer",
    initialWidth: SIDEBAR_INITIAL_WIDTH,
    position: { direction: "left" },
  });
  hideSidebarHeader(api);
  configureSidebarGroup(api);
}

// Locks the side bar's group and clamps its minimum width. Locking (dockview-
// core 7.0.4: `group.locked = true`) disables the group's center/tab drop
// zones so a dragged editor tab can never land in the tree; programmatic adds
// and the Ctrl+B toggle are unaffected. The minimum-width constraint stops the
// resize sash from shrinking the side bar below the activity-bar icon row (Bug
// B). Applied when the panel is created and re-applied on the restore reconcile
// in Dock.tsx (constraints and lock are not part of the serialized layout).
// No-op when the panel is absent (unit test or non-Tauri preview).
export function configureSidebarGroup(api: DockviewApi): void {
  const group = api.getPanel(SIDEBAR_PANEL_ID)?.group;
  if (!group) {
    return;
  }
  group.locked = true;
  group.api.setConstraints({ minimumWidth: SIDEBAR_MIN_WIDTH });
}

// Removes any panel that is not the side bar from the side bar's group.
//
// The side-bar group's header is hidden and it is locked, so a foreign panel
// that ends up there (e.g. a browser opened before the placement fix, persisted
// in an old layout) has no tab to select and buries the activity bar and tree -
// a softlock. Evicting such panels on restore heals a bad saved layout; it is a
// no-op when the group holds only the side bar. Snapshots the panel list first
// so removal does not disturb the iteration.
export function evictForeignSidebarPanels(api: DockviewApi): void {
  const group = api.getPanel(SIDEBAR_PANEL_ID)?.group;
  if (!group) {
    return;
  }
  const foreign = group.panels.filter((panel) => panel.id !== SIDEBAR_PANEL_ID);
  for (const panel of foreign) {
    api.removePanel(panel);
  }
}

// Hides the side-bar group's tab/header (its `.dv-tabs-and-actions-container`).
// dockview-core 7.0.4 exposes the group's header as a mutable `IHeader`; setting
// `hidden` removes the tab strip for THIS group only and is serialized as
// `hideHeader` in `toJSON` so it survives a restore. Re-applied on reconcile in
// Dock.tsx for layouts persisted before the tab was hidden. No-op when the panel
// is absent (unit test or non-Tauri preview).
export function hideSidebarHeader(api: DockviewApi): void {
  const group = api.getPanel(SIDEBAR_PANEL_ID)?.group;
  if (group) {
    group.header.hidden = true;
  }
}
