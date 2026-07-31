// The browser service: the frontend's boundary to the native embedded-browser
// commands. Each browser panel owns one native child webview managed by the
// Rust backend; this module is the thin, typed bridge that creates and destroys
// those webviews, drives their navigation, keeps them aligned to the panel
// rectangle, and subscribes to the backend's navigation-state events.
//
// Every call is wrapped so that running outside Tauri (a plain browser preview
// or a unit test) degrades to a console warning rather than throwing - the same
// pattern the filesystem service uses.
import { type UnlistenFn } from "@tauri-apps/api/event";

import { commands, events } from "../bindings";
import type { NavState } from "../browser/navState";
import { getDockApi } from "./dock";
import { editorGroupTarget } from "./editorGroup";

// A rectangle in the main webview's logical-pixel space, mirroring the Rust
// `PanelRect`. Measured from a panel's content region with getBoundingClientRect.
export interface PanelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

// The page a freshly opened browser panel loads.
export const DEFAULT_HOME_URL = "https://duckduckgo.com/";

// Monotonic counter minting unique, label-safe panel ids (`browser-<n>`). The
// id doubles as the native webview's label, so it stays to alphanumerics and a
// hyphen.
let panelCounter = 0;

// Creates the native browser webview for `panelId` over `rect`, loading `url`.
export async function createBrowser(
  panelId: string,
  url: string,
  rect: PanelRect,
): Promise<void> {
  try {
    await commands.browserCreate(panelId, url, rect);
  } catch (err) {
    console.warn("browser_create failed", err);
  }
}

// Destroys the native browser webview for `panelId`.
export async function destroyBrowser(panelId: string): Promise<void> {
  try {
    await commands.browserDestroy(panelId);
  } catch (err) {
    console.warn("browser_destroy failed", err);
  }
}

// Navigates the `panelId` webview to the resolved form of `input` (a URL, or a
// search query when the input is not a URL - the backend decides).
export async function navigateBrowser(panelId: string, input: string): Promise<void> {
  try {
    await commands.browserNavigate(panelId, input);
  } catch (err) {
    console.warn("browser_navigate failed", err);
  }
}

// Moves the `panelId` webview back one entry in its history.
export async function browserBack(panelId: string): Promise<void> {
  try {
    await commands.browserBack(panelId);
  } catch (err) {
    console.warn("browser_back failed", err);
  }
}

// Moves the `panelId` webview forward one entry in its history.
export async function browserForward(panelId: string): Promise<void> {
  try {
    await commands.browserForward(panelId);
  } catch (err) {
    console.warn("browser_forward failed", err);
  }
}

// Reloads the current page in the `panelId` webview.
export async function browserReload(panelId: string): Promise<void> {
  try {
    await commands.browserReload(panelId);
  } catch (err) {
    console.warn("browser_reload failed", err);
  }
}

// Stops the in-progress load in the `panelId` webview.
export async function browserStop(panelId: string): Promise<void> {
  try {
    await commands.browserStop(panelId);
  } catch (err) {
    console.warn("browser_stop failed", err);
  }
}

// Repositions and resizes the `panelId` webview to track its panel's rectangle.
export async function setBrowserBounds(panelId: string, rect: PanelRect): Promise<void> {
  try {
    await commands.browserSetBounds(panelId, rect);
  } catch (err) {
    console.warn("browser_set_bounds failed", err);
  }
}

// Shows or hides the `panelId` webview, following its panel-tab's visibility.
export async function setBrowserVisible(panelId: string, visible: boolean): Promise<void> {
  try {
    await commands.browserSetVisible(panelId, visible);
  } catch (err) {
    console.warn("browser_set_visible failed", err);
  }
}

// Sets the page zoom factor of the `panelId` webview to `factor`, mirroring the
// UI zoom so page content scales with the chrome. Page zoom is independent of
// the webview rectangle, so this does not alter the panel bounds.
export async function setBrowserZoom(panelId: string, factor: number): Promise<void> {
  try {
    await commands.browserSetZoom(panelId, factor);
  } catch (err) {
    console.warn("browser_set_zoom failed", err);
  }
}

// Subscribes to navigation-state snapshots for `panelId`, invoking `onState`
// for each. Returns a promise of the unlisten function; a no-op unlisten
// outside Tauri.
export async function onNavState(
  panelId: string,
  onState: (state: NavState) => void,
): Promise<UnlistenFn> {
  try {
    return await events.browserNavState.listen((event) => {
      if (event.payload.panelId === panelId) {
        onState(event.payload);
      }
    });
  } catch (err) {
    console.warn("failed to subscribe to browser nav state", err);
    return () => {};
  }
}

// Opens a new browser panel in the dock and activates it. Returns the new
// panel's id, or null when the dock is not mounted. The panel's content
// renderer (registered as the "browser" component) creates the native webview.
export function openBrowserPanel(url: string = DEFAULT_HOME_URL): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  panelCounter += 1;
  const id = `browser-${panelCounter}`;
  const panel = api.addPanel({
    id,
    component: "browser",
    title: "Browser",
    params: { url },
    // Open in the center editor area, never the active group - which, since the
    // Browser button lives in the side bar, would otherwise drop the browser
    // into the side-bar group and bury the activity bar and tree (a softlock).
    position: editorGroupTarget(api),
  });
  panel.api.setActive();
  return id;
}
