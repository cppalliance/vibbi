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

// Which body the side bar renders for a given activity-bar view. Views without a
// real implementation yet ("scm", "run") fall back to a placeholder.
export type SideBarViewKind = "explorer" | "search" | "placeholder";

// Maps an activity-bar view to the body the side bar should render. Pure so the
// selection is testable without mounting the component.
export function sideBarViewKind(view: ViewId): SideBarViewKind {
  if (view === "explorer") {
    return "explorer";
  }
  if (view === "search") {
    return "search";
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
export function addSidebarPanel(api: DockviewApi): void {
  api.addPanel({
    id: SIDEBAR_PANEL_ID,
    component: SIDEBAR_PANEL_ID,
    title: "Explorer",
    initialWidth: SIDEBAR_INITIAL_WIDTH,
    position: { direction: "left" },
  });
}
