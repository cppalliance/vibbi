// Layout persistence: bridges the Dockview layout to the Rust `save_layout` /
// `load_layout` commands. The layout is treated as an opaque JSON string on
// both sides; only this module knows it round-trips through the backend.
import { invoke } from "@tauri-apps/api/core";
import type { SerializedDockview } from "dockview-core";

// Persists the serialized layout. Failures (e.g. running outside Tauri during a
// plain browser preview) are swallowed to a console warning: a lost layout save
// must never break the editor.
export async function saveLayout(layout: SerializedDockview): Promise<void> {
  try {
    await invoke("save_layout", { layout: JSON.stringify(layout) });
  } catch (err) {
    console.warn("save_layout failed", err);
  }
}

// Loads the serialized layout, or null when none was saved (or the backend is
// unavailable), signalling the caller to build the default layout.
export async function loadLayout(): Promise<SerializedDockview | null> {
  try {
    const raw = await invoke<string | null>("load_layout");
    return raw ? (JSON.parse(raw) as SerializedDockview) : null;
  } catch (err) {
    console.warn("load_layout failed", err);
    return null;
  }
}
