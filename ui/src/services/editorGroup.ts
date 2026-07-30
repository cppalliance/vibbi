// Editor-group targeting: decides which Dockview group a newly opened editor
// tab should join, so editors ALWAYS land in an editor group and never in the
// reserved side bar or chat groups. Since the side bar (`sidebar`) and chat
// (`chat-<n>`) tabs moved into the Dockview grid, adding an editor to the
// "active" group could drop code into the tree or the agent pane and wreck the
// layout. The decision is split into a pure core (`chooseEditorGroupTarget`),
// exercised by tests without a live dock, and a thin `editorGroupTarget` that
// reads the current groups off the api.
import type { DockviewApi } from "dockview-core";

import { SIDEBAR_PANEL_ID } from "../shell/sidebarPanel";
import { isChatPanelId, isEditorPanelId } from "./panelKind";

// Where a new editor tab should be added, as a Dockview `RelativeGroup`
// position. `undefined` means there are no groups to anchor against (an empty
// dock); the caller then adds with no position, which creates the first group.
export type EditorGroupTarget =
  | {
      readonly referenceGroup: string;
      readonly direction: "within" | "above" | "right" | "left";
    }
  | undefined;

// A group as the pure decision needs to see it: its id and the ids of the
// panels it holds - enough to classify it as an editor, reserved, or neutral
// group without touching the live dock.
export interface GroupSnapshot {
  readonly id: string;
  readonly panelIds: readonly string[];
}

// Whether a group is reserved for a non-editor region (the side bar or a chat
// group) and so must never receive an editor tab.
function isReservedGroup(group: GroupSnapshot): boolean {
  return group.panelIds.some(
    (id) => id === SIDEBAR_PANEL_ID || isChatPanelId(id),
  );
}

// Whether a group already holds at least one editor tab.
function isEditorGroup(group: GroupSnapshot): boolean {
  return group.panelIds.some(isEditorPanelId);
}

// Chooses where a new editor tab should be added, given every current group.
// Priority, so editors always end up in the center and never in a reserved
// group:
//   1. Join an existing editor group as a tab (`within`).
//   2. Open a new editor group above a neutral group (e.g. the terminal/panel
//      area), which puts editors in the center over that group.
//   3. With only reserved groups present, open a new center group beside the
//      side bar (to its right) or, failing that, a chat group (to its left).
// Returns `undefined` only when there are no groups at all.
export function chooseEditorGroupTarget(
  groups: readonly GroupSnapshot[],
): EditorGroupTarget {
  const editorGroup = groups.find(isEditorGroup);
  if (editorGroup) {
    return { referenceGroup: editorGroup.id, direction: "within" };
  }
  const neutralGroup = groups.find((group) => !isReservedGroup(group));
  if (neutralGroup) {
    return { referenceGroup: neutralGroup.id, direction: "above" };
  }
  const sidebarGroup = groups.find((group) =>
    group.panelIds.includes(SIDEBAR_PANEL_ID),
  );
  if (sidebarGroup) {
    return { referenceGroup: sidebarGroup.id, direction: "right" };
  }
  const chatGroup = groups.find((group) => group.panelIds.some(isChatPanelId));
  if (chatGroup) {
    return { referenceGroup: chatGroup.id, direction: "left" };
  }
  return undefined;
}

// Reads the live groups off `api` and returns the add-panel position for a new
// editor tab. A thin wrapper over the pure `chooseEditorGroupTarget`.
export function editorGroupTarget(api: DockviewApi): EditorGroupTarget {
  const snapshot: GroupSnapshot[] = api.groups.map((group) => ({
    id: group.id,
    panelIds: group.panels.map((panel) => panel.id),
  }));
  return chooseEditorGroupTarget(snapshot);
}

// Removes every editor panel from a freshly restored layout. Editor document
// CONTENT is not persisted (only the layout is), so a restored editor tab has
// no backing buffer and would render as an empty ghost. Dropping them keeps the
// restore clean; reopening files with their content is a deferred feature. The
// tab-remove tracking (attachEditorTracking) disposes each dropped panel's
// placeholder document. Snapshots the panel list first so removal does not
// disturb the iteration.
export function dropRestoredEditorPanels(api: DockviewApi): void {
  const editors = api.panels.filter((panel) => isEditorPanelId(panel.id));
  for (const panel of editors) {
    api.removePanel(panel);
  }
}
