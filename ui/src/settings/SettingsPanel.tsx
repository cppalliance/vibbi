// The Settings panel: a simple form over the workbench's user preferences,
// opened as an editor-area tab. Each control reads a reactive signal and writes
// through the owning service (which persists), so the panel, the menus, and the
// keyboard shortcuts all stay in sync on one source of truth. Deliberately lean:
// a real settings schema/search can grow here later.
import { For, type JSX } from "solid-js";

import {
  decreaseFontSize,
  fontSize,
  inlineAiAuto,
  increaseFontSize,
  setInlineAiAuto,
  setWordWrap,
  wordWrap,
} from "../editor/editorSettings";
import { chooseTheme, theme, type Theme } from "../services/theme";
import {
  formatZoomPercent,
  resetZoom,
  zoom,
  zoomIn,
  zoomOut,
} from "../services/zoom";

const THEMES: readonly { value: Theme; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
];

export default function SettingsPanel(): JSX.Element {
  return (
    <div class="vibbi-settings">
      <h1 class="vibbi-settings-title">Settings</h1>

      <section class="vibbi-settings-row">
        <div class="vibbi-settings-label">
          <div class="vibbi-settings-name">Color Theme</div>
          <div class="vibbi-settings-desc">The workbench color theme.</div>
        </div>
        <select
          class="vibbi-settings-select"
          value={theme()}
          onChange={(event) => chooseTheme(event.currentTarget.value as Theme)}
        >
          <For each={THEMES}>
            {(option) => <option value={option.value}>{option.label}</option>}
          </For>
        </select>
      </section>

      <section class="vibbi-settings-row">
        <label class="vibbi-settings-label" for="vibbi-setting-wordwrap">
          <div class="vibbi-settings-name">Word Wrap</div>
          <div class="vibbi-settings-desc">
            Wrap long lines in the editor to the viewport width.
          </div>
        </label>
        <input
          id="vibbi-setting-wordwrap"
          type="checkbox"
          class="vibbi-settings-checkbox"
          checked={wordWrap()}
          onChange={(event) => setWordWrap(event.currentTarget.checked)}
        />
      </section>

      <section class="vibbi-settings-row">
        <label class="vibbi-settings-label" for="vibbi-setting-inline-ai">
          <div class="vibbi-settings-name">Auto Inline Completion</div>
          <div class="vibbi-settings-desc">
            Request an AI suggestion automatically after a typing pause (each
            trigger is a model call). When off, use Alt+\ to trigger one.
          </div>
        </label>
        <input
          id="vibbi-setting-inline-ai"
          type="checkbox"
          class="vibbi-settings-checkbox"
          checked={inlineAiAuto()}
          onChange={(event) => setInlineAiAuto(event.currentTarget.checked)}
        />
      </section>

      <section class="vibbi-settings-row">
        <div class="vibbi-settings-label">
          <div class="vibbi-settings-name">Editor Font Size</div>
          <div class="vibbi-settings-desc">
            The code editor's font size, in pixels ({fontSize()}px).
          </div>
        </div>
        <div class="vibbi-settings-zoom">
          <button
            type="button"
            onClick={() => decreaseFontSize()}
            aria-label="Decrease font size"
          >
            <i class="codicon codicon-remove" aria-hidden="true" />
          </button>
          <button type="button" disabled>
            {fontSize()}px
          </button>
          <button
            type="button"
            onClick={() => increaseFontSize()}
            aria-label="Increase font size"
          >
            <i class="codicon codicon-add" aria-hidden="true" />
          </button>
        </div>
      </section>

      <section class="vibbi-settings-row">
        <div class="vibbi-settings-label">
          <div class="vibbi-settings-name">Zoom</div>
          <div class="vibbi-settings-desc">
            The whole-UI zoom level ({formatZoomPercent(zoom())}).
          </div>
        </div>
        <div class="vibbi-settings-zoom">
          <button type="button" onClick={() => zoomOut()} aria-label="Zoom out">
            <i class="codicon codicon-remove" aria-hidden="true" />
          </button>
          <button type="button" onClick={() => resetZoom()}>
            {formatZoomPercent(zoom())}
          </button>
          <button type="button" onClick={() => zoomIn()} aria-label="Zoom in">
            <i class="codicon codicon-add" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}
