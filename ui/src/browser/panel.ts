// The browser Dockview panel: a URL bar and navigation controls over a content
// region that a native WebView2 child webview floats on top of. Dockview drives
// panel contents imperatively, so this is plain DOM (matching the editor
// panels), not a Solid component.
//
// The DOM here is only the chrome and an empty host div. The actual page is
// rendered by a separate native webview the Rust backend positions over the
// host's rectangle; this panel's job is to keep that webview aligned (on move,
// resize, and window resize), hidden when its tab is not visible, and to relay
// button and address-bar actions to the backend. Navigation state flows back
// through events, keeping the URL bar and buttons in sync.
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { UnlistenFn } from "@tauri-apps/api/event";

import {
  DEFAULT_HOME_URL,
  browserBack,
  browserForward,
  browserReload,
  browserStop,
  createBrowser,
  destroyBrowser,
  navigateBrowser,
  onNavState,
  setBrowserBounds,
  setBrowserVisible,
  setBrowserZoom,
  type PanelRect,
} from "../services/browser";
import { onZoomChange, zoom } from "../services/zoom";
import { scaleRect } from "./bounds";
import { initialNavState, navButtonState, type NavState } from "./navState";

// The panel api handed to a renderer (used for title and visibility signals).
type PanelApi = GroupPanelPartInitParameters["api"];

// Builds a toolbar button carrying a Codicon glyph (by codicon id) and an
// accessible name. The `<i class="codicon codicon-...">` inherits the button's
// token-driven color; no CDN, the font ships with the app.
function toolbarButton(codicon: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "vibbi-browser-btn";
  const glyph = document.createElement("i");
  glyph.className = `codicon codicon-${codicon}`;
  glyph.setAttribute("aria-hidden", "true");
  button.appendChild(glyph);
  button.title = label;
  button.setAttribute("aria-label", label);
  return button;
}

class BrowserPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly host: HTMLElement;
  private readonly urlInput: HTMLInputElement;
  private readonly backButton: HTMLButtonElement;
  private readonly forwardButton: HTMLButtonElement;
  private readonly reloadButton: HTMLButtonElement;
  private readonly spinner: HTMLElement;

  private panelId = "";
  private panelApi: PanelApi | null = null;
  private nav: NavState = initialNavState("", "");
  private visible = true;

  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  private resizeObserver: ResizeObserver | null = null;
  private readonly disposers: Array<() => void> = [];

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-browser-panel";

    const toolbar = document.createElement("div");
    toolbar.className = "vibbi-browser-toolbar";

    this.backButton = toolbarButton("arrow-left", "Back");
    this.forwardButton = toolbarButton("arrow-right", "Forward");
    this.reloadButton = toolbarButton("refresh", "Reload");

    this.urlInput = document.createElement("input");
    this.urlInput.type = "text";
    this.urlInput.className = "vibbi-browser-url";
    this.urlInput.spellcheck = false;
    this.urlInput.placeholder = "Search or enter address";

    this.spinner = document.createElement("span");
    this.spinner.className = "vibbi-browser-spinner";
    this.spinner.setAttribute("aria-hidden", "true");

    toolbar.append(
      this.backButton,
      this.forwardButton,
      this.reloadButton,
      this.urlInput,
      this.spinner,
    );

    this.host = document.createElement("div");
    this.host.className = "vibbi-browser-host";

    this.root.append(toolbar, this.host);

    // Handlers read `this.panelId` lazily, so wiring them before `init` sets it
    // is safe: no click can arrive before the panel is initialized.
    this.backButton.addEventListener("click", () => void browserBack(this.panelId));
    this.forwardButton.addEventListener("click", () => void browserForward(this.panelId));
    this.reloadButton.addEventListener("click", () => {
      if (this.nav.loading) {
        void browserStop(this.panelId);
      } else {
        void browserReload(this.panelId);
      }
    });
    this.urlInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void navigateBrowser(this.panelId, this.urlInput.value);
      }
    });
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    this.panelId = params.api.id;
    this.panelApi = params.api;

    const raw = params.params ?? {};
    const url = typeof raw["url"] === "string" ? raw["url"] : DEFAULT_HOME_URL;
    this.nav = initialNavState(this.panelId, url);
    this.applyNav(this.nav);

    void onNavState(this.panelId, (state) => {
      this.nav = state;
      this.applyNav(state);
    }).then((un) => {
      // If the panel was disposed before the listen promise resolved, the
      // cleanup already ran; unsubscribe immediately instead of leaking.
      if (this.disposed) {
        un();
      } else {
        this.unlisten = un;
      }
    });

    void createBrowser(this.panelId, url, this.currentRect());
    // The child webview is not scaled by the main webview's zoom, so mirror the
    // current UI zoom onto its page content right after creating it.
    void setBrowserZoom(this.panelId, zoom());

    this.visible = params.api.isVisible;
    void setBrowserVisible(this.panelId, this.visible);

    const visibilitySub = params.api.onDidVisibilityChange((event) => {
      this.visible = event.isVisible;
      void setBrowserVisible(this.panelId, event.isVisible);
      if (event.isVisible) {
        this.syncBounds();
      }
    });
    const activeSub = params.api.onDidActiveChange(() => {
      if (this.visible) {
        this.syncBounds();
      }
    });
    // A move to another group changes the panel's position without resizing it,
    // so track every layout change, not just this panel's dimensions.
    const layoutSub = params.containerApi.onDidLayoutChange(() => {
      if (this.visible) {
        this.syncBounds();
      }
    });

    this.resizeObserver = new ResizeObserver(() => {
      if (this.visible) {
        this.syncBounds();
      }
    });
    this.resizeObserver.observe(this.host);

    const onWindowResize = () => {
      if (this.visible) {
        this.syncBounds();
      }
    };
    window.addEventListener("resize", onWindowResize);

    // A UI zoom change rescales the main webview but not this child webview, and
    // it fires no resize or layout event, so realign the bounds and mirror the
    // new zoom onto the page content explicitly when zoom moves.
    const unsubscribeZoom = onZoomChange((factor) => {
      void setBrowserZoom(this.panelId, factor);
      if (this.visible) {
        this.syncBounds();
      }
    });

    this.disposers.push(
      () => visibilitySub.dispose(),
      () => activeSub.dispose(),
      () => layoutSub.dispose(),
      () => window.removeEventListener("resize", onWindowResize),
      unsubscribeZoom,
    );

    // The host has no measured size until the first layout pass; sync once it
    // does so the freshly created webview lands over the panel.
    requestAnimationFrame(() => this.syncBounds());
  }

  layout(_width: number, _height: number): void {
    if (this.visible) {
      this.syncBounds();
    }
  }

  dispose(): void {
    this.disposed = true;
    void destroyBrowser(this.panelId);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    for (const dispose of this.disposers) {
      dispose();
    }
    this.disposers.length = 0;
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
  }

  // The host's rectangle in the window's logical-pixel space. getBoundingClientRect
  // returns CSS pixels in the main webview's layout, which the webview zoom factor
  // scales into the window: a UI zoom of z renders a CSS coordinate c at window
  // pixel c * z. The embedded browser child webview is positioned in window logical
  // pixels and is not itself zoomed, so the CSS rect is multiplied by the current
  // zoom to keep it aligned under any zoom level.
  private currentRect(): PanelRect {
    const bounds = this.host.getBoundingClientRect();
    return scaleRect(bounds.left, bounds.top, bounds.width, bounds.height, zoom());
  }

  private syncBounds(): void {
    void setBrowserBounds(this.panelId, this.currentRect());
  }

  // Reflects the latest navigation state in the toolbar: button enablement, the
  // reload/stop glyph, the spinner, the address (unless the user is editing it),
  // and the tab title.
  private applyNav(nav: NavState): void {
    const buttons = navButtonState(nav);
    this.backButton.disabled = buttons.backDisabled;
    this.forwardButton.disabled = buttons.forwardDisabled;
    const stopping = buttons.stopReloadMode === "stop";
    const reloadGlyph = this.reloadButton.querySelector("i");
    if (reloadGlyph) {
      reloadGlyph.className = `codicon codicon-${stopping ? "close" : "refresh"}`;
    }
    this.reloadButton.title = stopping ? "Stop" : "Reload";
    this.spinner.classList.toggle("loading", buttons.showSpinner);

    if (document.activeElement !== this.urlInput) {
      this.urlInput.value = nav.url;
    }
    this.panelApi?.setTitle(nav.title.trim() === "" ? "Browser" : nav.title);
  }
}

// Factory for the Dockview "browser" component.
export function createBrowserPanel(): IContentRenderer {
  return new BrowserPanel();
}
