// Session restore for file-backed editor tabs. Only the Dockview LAYOUT is
// persisted, not editor CONTENT, so a restored editor tab must re-read its file
// from disk to come back with real text. This module reads those files back
// BEFORE `fromJSON` mounts the panels, so the panel renderer can resolve a
// restored document with its content already in hand (no empty flash, no async
// race). Untitled (pathless) buffers cannot be restored, and files that no
// longer read (moved or deleted) are dropped too - which is what keeps the old
// "empty ghost tab" bug from returning: a panel is kept only when its content
// actually loaded.
import type { DockviewApi, SerializedDockview } from "dockview-core";

import { readFile } from "./fs";
import { isEditorPanelId } from "./panelKind";

// A file-backed editor panel found in a persisted layout: the panel id to
// rebind and the file path to re-read. Untitled editors have no path and so are
// not restorable (they never appear here).
export interface RestorableEditor {
  readonly panelId: string;
  readonly path: string;
}

// Reads a string field off a persisted panel's params bag, tolerating any
// shape (the params are opaque JSON from disk). Returns undefined for a missing
// or non-string value, so a malformed layout degrades to "not restorable".
function paramString(params: unknown, key: string): string | undefined {
  if (typeof params !== "object" || params === null) {
    return undefined;
  }
  const value = (params as Record<string, unknown>)[key];
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

// Extracts the file-backed editor panels from a persisted layout. Pure (no IO),
// so the "which panels can be reopened" decision is unit-testable without a
// dock or the filesystem. Editor panels without a `path` param (untitled
// buffers) are skipped.
export function restorableEditorPanels(
  serialized: SerializedDockview,
): RestorableEditor[] {
  const result: RestorableEditor[] = [];
  for (const [id, state] of Object.entries(serialized.panels)) {
    if (!isEditorPanelId(id)) {
      continue;
    }
    const path = paramString(state.params, "path");
    if (path) {
      result.push({ panelId: id, path });
    }
  }
  return result;
}

// The content read back for a restored editor panel, keyed by panel id. Filled
// by `prepareEditorRestore` before `fromJSON` and consulted by the editor
// service's `resolvePanelDocument` as each panel mounts, then cleared once the
// restore settles. Only panels whose file actually read land here.
const pending = new Map<string, string>();

// Re-reads every file-backed editor panel in `serialized` from disk, populating
// the pending-restore cache. Reads run concurrently; a file that fails to read
// (moved, deleted, outside a root) is simply omitted, so its panel is dropped
// rather than restored empty. Must be awaited before `fromJSON` so the content
// is available synchronously when the panels mount.
export async function prepareEditorRestore(
  serialized: SerializedDockview,
): Promise<void> {
  clearEditorRestore();
  const restorable = restorableEditorPanels(serialized);
  await Promise.all(
    restorable.map(async ({ panelId, path }) => {
      try {
        pending.set(panelId, await readFile(path));
      } catch (err) {
        console.warn("session restore: failed to reopen", path, err);
      }
    }),
  );
}

// The restored content for `panelId`, or undefined when the panel is not a
// successfully-read file-backed editor. Consulted by `resolvePanelDocument`.
export function restoredEditorContent(panelId: string): string | undefined {
  return pending.get(panelId);
}

// The panel ids that were successfully restored (their files read back). Used
// to drop every other restored editor panel after `fromJSON`.
function restoredPanelIds(): ReadonlySet<string> {
  return new Set(pending.keys());
}

// Clears the pending-restore cache. Called once the restore has settled so a
// later reset-layout or re-restore starts clean.
export function clearEditorRestore(): void {
  pending.clear();
}

// Removes every restored editor panel whose file was NOT read back: untitled
// buffers (no content is persisted for them) and files that no longer read.
// Kept panels are the file-backed ones already hydrated with their content by
// `resolvePanelDocument`. Snapshots the panel list first so removal does not
// disturb the iteration. Each dropped panel's placeholder document is disposed
// by the editor tab-remove tracking.
export function dropUnrestoredEditorPanels(api: DockviewApi): void {
  const restored = restoredPanelIds();
  const editors = api.panels.filter(
    (panel) => isEditorPanelId(panel.id) && !restored.has(panel.id),
  );
  for (const panel of editors) {
    api.removePanel(panel);
  }
}
