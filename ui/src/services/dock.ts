// Dock controller: a thin, non-reactive bridge to the imperative Dockview api.
// Dockview owns its own DOM and state, so the shell holds a single live handle
// here rather than mirroring the dock in Solid signals. Commands (reset layout,
// focus a panel) act on the dock through these functions.
import type { DockviewApi } from "dockview-core";

import { buildDefaultLayout } from "../shell/defaultLayout";
import { SIDEBAR_PANEL_ID } from "../shell/sidebarPanel";

let api: DockviewApi | null = null;

// Records the live Dockview api. Called once when the dock mounts; passing null
// on teardown clears the handle so stale commands become no-ops.
export function setDockApi(next: DockviewApi | null): void {
  api = next;
}

// The live Dockview api, or null when the dock is not mounted. Callers that add
// or address panels (e.g. the editor service) read the handle through this.
export function getDockApi(): DockviewApi | null {
  return api;
}

// Clears the current layout and rebuilds the default arrangement. No-op when the
// dock is not mounted (e.g. during a unit test or a non-Tauri preview).
export function resetLayout(): void {
  if (!api) {
    return;
  }
  api.clear();
  buildDefaultLayout(api);
}

// Activates the panel with `id`, bringing its tab to the front. Returns whether
// the panel was found.
export function focusPanel(id: string): boolean {
  const panel = api?.getPanel(id);
  if (!panel) {
    return false;
  }
  panel.api.setActive();
  return true;
}

// Hides or shows the docked side bar without destroying it. Toggling the panel's
// GROUP visibility (dockview-core 7.0.4) preserves the Explorer's state and the
// side bar's width across hides, unlike a remove/re-add. No-op when the dock or
// the side bar panel is absent (unit test or non-Tauri preview).
export function setSidebarVisible(visible: boolean): void {
  api?.getPanel(SIDEBAR_PANEL_ID)?.group.api.setVisible(visible);
}

// Brings the side bar to the front and gives it focus, so clicking an
// activity-bar icon reveals and focuses it. No-op when the dock or panel is
// absent.
export function focusSidebar(): void {
  api?.getPanel(SIDEBAR_PANEL_ID)?.api.setActive();
}

// Updates the side bar tab title (e.g. to track the active activity-bar view).
// No-op when the dock or panel is absent.
export function setSidebarTitle(title: string): void {
  api?.getPanel(SIDEBAR_PANEL_ID)?.api.setTitle(title);
}
