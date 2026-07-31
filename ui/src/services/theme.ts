// Theme service: the selected color theme plus the plumbing that applies it to
// the document and persists the choice. The theme is a single Solid signal so
// any component can read it reactively; the actual styling is done entirely by
// CSS custom properties (see tokens.css), so applying a theme is just flipping
// the `data-theme` attribute on <html> and the whole shell restyles.
import { createSignal } from "solid-js";

import { initSettings, updateSettings } from "./settings";

// The available color themes. Dark is the default (the base `:root` token set);
// light is the `[data-theme="light"]` override in tokens.css.
export type Theme = "dark" | "light";

// The default theme when nothing is persisted.
const DEFAULT_THEME: Theme = "dark";

// The pure toggle reducer: the theme that follows `theme`. Exported (and free of
// any DOM or persistence) so the toggle behaviour is unit-testable on its own.
export function nextTheme(theme: Theme): Theme {
  return theme === "dark" ? "light" : "dark";
}

const [theme, setThemeSignal] = createSignal<Theme>(DEFAULT_THEME);

// The current theme as a reactive accessor.
export { theme };

// Writes the theme to the document root so the CSS token overrides take effect.
// Guarded for non-DOM contexts (unit tests) where `document` is absent.
function applyThemeToDocument(next: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = next;
  }
}

// Sets the active theme and applies it to the document, without persisting.
// Used by initialization; `toggleTheme` adds the persistence step.
export function setTheme(next: Theme): void {
  setThemeSignal(next);
  applyThemeToDocument(next);
}

// Flips between dark and light, applies the result, and persists it so the
// choice survives a restart. Persistence runs fire-and-forget; a failed save is
// handled (and swallowed) inside the settings service.
export function toggleTheme(): void {
  const next = nextTheme(theme());
  setTheme(next);
  void updateSettings({ theme: next });
}

// Sets the theme to a specific value, applies it, and persists it - the Settings
// panel's theme picker (as opposed to `toggleTheme`'s flip).
export function chooseTheme(next: Theme): void {
  setTheme(next);
  void updateSettings({ theme: next });
}

// Loads the persisted theme (falling back to the default) and applies it. Call
// once at startup, before the shell paints, so there is no flash of the wrong
// theme.
export async function initTheme(): Promise<void> {
  const settings = await initSettings();
  setTheme(settings.theme ?? DEFAULT_THEME);
}
