// Dock controller: a thin, non-reactive bridge to the imperative Dockview api.
// Dockview owns its own DOM and state, so the shell holds a single live handle
// here rather than mirroring the dock in Solid signals. Commands (reset layout,
// focus a panel) act on the dock through these functions.
import type { DockviewApi } from "dockview-core";

import { buildDefaultLayout } from "../shell/defaultLayout";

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
