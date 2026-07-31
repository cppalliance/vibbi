// Opens the Settings panel as a single editor-area tab (see settings/
// SettingsPanel.tsx). It is a singleton - opening it again reveals the existing
// tab rather than stacking duplicates - and lands in the center editor area, not
// a reserved group, like editors and the diff view.
import { getDockApi } from "./dock";
import { editorGroupTarget } from "./editorGroup";

// The singleton Settings panel id.
const SETTINGS_PANEL_ID = "settings";

// Opens or reveals the Settings panel. No-op when the dock is not mounted.
export function openSettingsPanel(): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const existing = api.getPanel(SETTINGS_PANEL_ID);
  if (existing) {
    existing.api.setActive();
    return;
  }
  api.addPanel({
    id: SETTINGS_PANEL_ID,
    component: "settings",
    title: "Settings",
    position: editorGroupTarget(api),
  });
}
