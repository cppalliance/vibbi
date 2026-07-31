// Layout persistence: bridges the Dockview layout to the Rust `save_layout` /
// `load_layout` commands. The layout is treated as an opaque JSON string on
// both sides; only this module knows it round-trips through the backend.
import type { SerializedDockview } from "dockview-core";

import { commands } from "../bindings";

// Persists the serialized layout. Failures (e.g. running outside Tauri during a
// plain browser preview) are swallowed to a console warning: a lost layout save
// must never break the editor.
export async function saveLayout(layout: SerializedDockview): Promise<void> {
  try {
    await commands.saveLayout(JSON.stringify(layout));
  } catch (err) {
    console.warn("save_layout failed", err);
  }
}

// Upgrades a persisted layout whose panel was saved with the generic
// "placeholder" component for a slot that now has a real renderer. `fromJSON`
// restores components verbatim, so without this a returning user keeps the old
// placeholder forever. Currently only the Problems panel (id "problems"), which
// shipped as a placeholder before the diagnostics panel existed. Mutates and
// returns `layout` (a freshly parsed object owned by the caller).
export function migrateLayoutComponents(
  layout: SerializedDockview,
): SerializedDockview {
  const problems = layout.panels["problems"];
  if (problems && problems.contentComponent === "placeholder") {
    problems.contentComponent = "problems";
  }
  return layout;
}

// A lightweight shape guard for a persisted Dockview layout. The full type is
// large, so this only confirms the one field `fromJSON` requires (a `grid`
// object); anything else degrades to the default layout rather than feeding
// `fromJSON` malformed JSON.
function isSerializedDockview(value: unknown): value is SerializedDockview {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const grid = (value as Record<string, unknown>).grid;
  return typeof grid === "object" && grid !== null;
}

// Loads the serialized layout, or null when none was saved, the backend is
// unavailable, or the stored JSON is unusable - signalling the caller to build
// the default layout.
export async function loadLayout(): Promise<SerializedDockview | null> {
  try {
    const raw = await commands.loadLayout();
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isSerializedDockview(parsed) ? parsed : null;
  } catch (err) {
    console.warn("load_layout failed", err);
    return null;
  }
}
