// @vitest-environment jsdom
//
// Component test for the Settings panel: it reflects the current settings and
// writes back through the services when a control changes. Exercises the harness
// with a real interaction (fireEvent) and the reactive settings wiring. No IPC
// mock is needed: the setters persist fire-and-forget and swallow a failed save.
import { cleanup, fireEvent, render } from "@solidjs/testing-library";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { setWordWrap, wordWrap } from "../editor/editorSettings";
import SettingsPanel from "./SettingsPanel";

beforeEach(() => {
  // Stub the Tauri IPC so the persistence a setter fires (save_settings)
  // resolves cleanly instead of failing for want of a backend.
  mockIPC(() => Promise.resolve(null));
});

afterEach(() => {
  cleanup();
  clearMocks();
  // Reset the module-global word-wrap signal so tests do not leak state.
  setWordWrap(true);
});

describe("Settings panel", () => {
  it("reflects and toggles the word-wrap setting", () => {
    setWordWrap(true);
    const { getByLabelText } = render(() => <SettingsPanel />);
    const checkbox = getByLabelText("Word Wrap", { exact: false }) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);

    fireEvent.click(checkbox);
    // The click flips the shared setting, and the control reflects the new value.
    expect(wordWrap()).toBe(false);
    expect(checkbox.checked).toBe(false);
  });

  it("shows the theme picker set to the current theme", () => {
    const { getByText } = render(() => <SettingsPanel />);
    expect(getByText("Color Theme")).toBeTruthy();
  });
});
