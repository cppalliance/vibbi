import { describe, expect, it } from "vitest";

import { initialNavState, navButtonState, type NavState } from "./navState";

describe("initialNavState", () => {
  it("starts at the url with no history and not loading", () => {
    const nav = initialNavState("browser-1", "https://example.com/");
    expect(nav).toEqual({
      panelId: "browser-1",
      url: "https://example.com/",
      title: "",
      loading: false,
      canGoBack: false,
      canGoForward: false,
    });
  });
});

describe("navButtonState", () => {
  const base: NavState = {
    panelId: "browser-1",
    url: "https://example.com/",
    title: "Example",
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };

  it("disables both history buttons when there is no history", () => {
    const state = navButtonState(base);
    expect(state.backDisabled).toBe(true);
    expect(state.forwardDisabled).toBe(true);
  });

  it("enables the history buttons the nav state allows", () => {
    const state = navButtonState({ ...base, canGoBack: true, canGoForward: false });
    expect(state.backDisabled).toBe(false);
    expect(state.forwardDisabled).toBe(true);
  });

  it("shows reload and no spinner when idle", () => {
    const state = navButtonState({ ...base, loading: false });
    expect(state.stopReloadMode).toBe("reload");
    expect(state.showSpinner).toBe(false);
  });

  it("shows stop and the spinner while loading", () => {
    const state = navButtonState({ ...base, loading: true });
    expect(state.stopReloadMode).toBe("stop");
    expect(state.showSpinner).toBe(true);
  });
});
