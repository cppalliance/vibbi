// Pure navigation-state helpers for the browser panel. The `NavState` mirrors
// the Rust `vibbi_browser::NavState` wire type (already camelCase on the wire),
// and `navButtonState` derives the toolbar's presentation from it. Kept pure
// and free of DOM so the URL-bar logic is unit tested without a webview.

// A snapshot of one browser panel's navigation state, as emitted by the backend.
export interface NavState {
  readonly panelId: string;
  readonly url: string;
  readonly title: string;
  readonly loading: boolean;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
}

// The toolbar presentation derived from a nav state: which history buttons are
// disabled, whether the reload/stop button acts as stop, and whether the
// loading spinner shows.
export interface NavButtonState {
  readonly backDisabled: boolean;
  readonly forwardDisabled: boolean;
  readonly stopReloadMode: "stop" | "reload";
  readonly showSpinner: boolean;
}

// Returns the nav state for a freshly opened panel: at `url`, not loading, with
// no history on either side.
export function initialNavState(panelId: string, url: string): NavState {
  return {
    panelId,
    url,
    title: "",
    loading: false,
    canGoBack: false,
    canGoForward: false,
  };
}

// Derives the toolbar's button presentation from a nav state. While a page is
// loading the reload button becomes a stop button and the spinner shows; the
// back/forward buttons follow the tracked history.
export function navButtonState(nav: NavState): NavButtonState {
  return {
    backDisabled: !nav.canGoBack,
    forwardDisabled: !nav.canGoForward,
    stopReloadMode: nav.loading ? "stop" : "reload",
    showSpinner: nav.loading,
  };
}
