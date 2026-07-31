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
  // The UI zoom factor (1.0 is 100%); see the zoom service for the range.
  readonly zoom?: number;
  // Whether the editor wraps long lines (VS Code `editor.wordWrap`).
  readonly wordWrap?: boolean;
  // The editor font size in pixels (VS Code `editor.fontSize`).
  readonly editorFontSize?: number;
  // Whether inline AI completions auto-trigger after a typing pause.
  readonly inlineAiAuto?: boolean;
}

// The last known settings, kept in memory so `updateSettings` can merge a
// single-field change without re-reading the file and without clobbering the
// other fields. Seeded by the shared `initSettings` load at startup.
let current: Settings = {};

// Memoizes the one-time startup load. The first caller starts the read; every
// later caller awaits the same promise, so the settings file is read exactly
// once no matter how many startup readers (theme, zoom, ...) ask for it.
let initPromise: Promise<Settings> | null = null;

// Merges `patch` onto `base` and returns a new object, preserving the fields
// the patch does not mention. Pure (no cache, no IPC) so the merge behaviour is
// unit-testable on its own. Last write wins per field.
export function mergeSettings(
  base: Settings,
  patch: Partial<Settings>,
): Settings {
  return { ...base, ...patch };
}

// Parses persisted settings JSON, keeping only fields whose shape is known: a
// closed-union theme and a finite numeric zoom. Anything unrecognized is
// dropped so a corrupt or newer file degrades to defaults per field rather than
// seeding `current` with untrusted values.
function parseSettings(raw: string): Settings {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null) {
    return {};
  }
  const obj = parsed as Record<string, unknown>;
  const result: {
    theme?: Theme;
    zoom?: number;
    wordWrap?: boolean;
    editorFontSize?: number;
    inlineAiAuto?: boolean;
  } = {};
  if (obj.theme === "dark" || obj.theme === "light") {
    result.theme = obj.theme;
  }
  if (typeof obj.zoom === "number" && Number.isFinite(obj.zoom)) {
    result.zoom = obj.zoom;
  }
  if (typeof obj.wordWrap === "boolean") {
    result.wordWrap = obj.wordWrap;
  }
  if (typeof obj.editorFontSize === "number" && Number.isFinite(obj.editorFontSize)) {
    result.editorFontSize = obj.editorFontSize;
  }
  if (typeof obj.inlineAiAuto === "boolean") {
    result.inlineAiAuto = obj.inlineAiAuto;
  }
  return result;
}

// Reads and parses the persisted settings, or an empty object when none were
// saved, the backend is unavailable (a plain browser preview), or the stored
// JSON is unreadable. The result also seeds the in-memory copy used for merges.
export async function loadSettings(): Promise<Settings> {
  try {
    const raw = await commands.loadSettings();
    current = raw ? parseSettings(raw) : {};
  } catch (err) {
    console.warn("load_settings failed", err);
    current = {};
  }
  return current;
}

// Loads the persisted settings exactly once and seeds the in-memory cache,
// memoizing the load so concurrent startup readers share a single IPC call. The
// cache is only trusted as "loaded" after this resolves; await it before any
// settings-dependent startup work.
export function initSettings(): Promise<Settings> {
  if (!initPromise) {
    initPromise = loadSettings();
  }
  return initPromise;
}

// Persists the whole settings object. A failed write is swallowed to a console
// warning: a lost preference save must never surface as an error to the user.
export async function saveSettings(settings: Settings): Promise<void> {
  try {
    await commands.saveSettings(JSON.stringify(settings));
  } catch (err) {
    console.warn("save_settings failed", err);
  }
}

// Merges `patch` into the current settings and persists the result, so writing
// one preference (e.g. zoom) preserves the others (e.g. theme). The in-memory
// cache updates synchronously, but the disk write first awaits the one-time
// load and re-merges on top of the loaded settings, so an early write during
// startup can never persist over (and drop) a not-yet-loaded field. Last write
// wins; a failed write is swallowed by `saveSettings`.
export async function updateSettings(patch: Partial<Settings>): Promise<void> {
  current = mergeSettings(current, patch);
  await initSettings();
  current = mergeSettings(current, patch);
  await saveSettings(current);
}
