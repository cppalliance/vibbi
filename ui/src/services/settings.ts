// Settings persistence: bridges the workbench's user preferences to the Rust
// `save_settings` / `load_settings` commands. Settings are an opaque JSON object
// on the wire (mirroring how the Dockview layout round-trips); only this module
// knows the shape. Failures degrade to defaults so a lost preference never
// breaks the editor - the same contract the layout bridge uses.
import { commands } from "../bindings";
import type { Theme } from "./theme";

// The persisted user preferences. Every field is optional so an older or newer
// settings file still loads; missing fields fall back to their defaults.
export interface Settings {
  readonly theme?: Theme;
}

// Reads and parses the persisted settings, or an empty object when none were
// saved, the backend is unavailable (a plain browser preview), or the stored
// JSON is unreadable.
export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await commands.loadSettings();
    return raw ? (JSON.parse(raw) as Settings) : {};
  } catch (err) {
    console.warn("load_settings failed", err);
    return {};
  }
}

// Persists the settings object. A failed write is swallowed to a console
// warning: a lost preference save must never surface as an error to the user.
export async function saveSettings(settings: Settings): Promise<void> {
  try {
    await commands.saveSettings(JSON.stringify(settings));
  } catch (err) {
    console.warn("save_settings failed", err);
  }
}
