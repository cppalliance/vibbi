// The static app-shell frame: a menu bar, a left activity bar (icon rail), and a
// status bar wrapped around the center dock. The Primary Side Bar now lives
// inside the dock (see SideBar.tsx) so it gets a real resize sash; only the
// activity bar remains fixed chrome. The two pieces of chrome state (selected
// view, side-bar visibility) live in the workbench service so commands can
// toggle them too. This component also mounts the interaction surfaces (command
// palette, quick open, notifications, context menus) and owns the global
// keybindings.
import { For, createEffect, onCleanup, onMount, type JSX } from "solid-js";

import Dock from "./Dock";
import { ResizeHandles } from "./ResizeHandles";
import { TitleBar } from "./TitleBar";
import "./shell.css";
import { activityBarClick } from "./sidebarPanel";
import {
  openCommandPalette,
  openQuickOpen,
  registerBuiltinCommands,
} from "../commands/builtins";
import { ContextMenu } from "../components/ContextMenu";
import { Notifications } from "../components/Notifications";
import { QuickOverlay } from "../components/QuickOverlay";
import { openBrowserPanel } from "../services/browser";
import { openChatPanel } from "../services/chat";
import { setSidebarTitle } from "../services/dock";
import { newUntitledDocument, saveActiveDocument } from "../services/editor";
import { notifyInfo } from "../services/notifications";
import { initTheme } from "../services/theme";
import { activeView, showView, sideBarOpen, toggleSideBar, viewLabel, type ViewId } from "../services/workbench";
import { formatZoomPercent, initZoom, resetZoom, zoom, zoomIn, zoomOut } from "../services/zoom";

// The views the activity bar can select. Only Explorer and Search have real
// intent for now; the rest select the same mechanism and render a placeholder.
// `icon` is a Codicon id (rendered as `codicon codicon-<icon>`); labels come
// from the workbench service so the activity bar and side-bar header agree.
const VIEWS = [
  { id: "explorer", icon: "files" },
  { id: "search", icon: "search" },
  { id: "scm", icon: "source-control" },
  { id: "run", icon: "debug-alt" },
] as const satisfies readonly { id: ViewId; icon: string }[];

export default function Shell(): JSX.Element {
  registerBuiltinCommands();

  // Apply the persisted theme as early as possible so the shell paints in the
  // chosen theme; a first run (nothing persisted) resolves to the dark default.
  void initTheme();

  // Clicking the active view's icon toggles the side bar, matching VS Code.
  const selectView = (id: ViewId) => {
    if (activityBarClick(id, activeView(), sideBarOpen()) === "collapse") {
      toggleSideBar();
    } else {
      showView(id);
    }
  };

  // Keep the docked side bar's tab title tracking the active view, so it reads
  // "Search" when Search is active rather than staying on "Explorer". The dock
  // call is a no-op until the side bar panel exists.
  createEffect(() => {
    setSidebarTitle(viewLabel(activeView()));
  });

  // Restore the persisted zoom factor now that the shell (and therefore the
  // webview) is mounted; a first run resolves to 100%.
  onMount(() => {
    void initZoom();
  });

  // Global keybindings for the interaction surfaces. Kept here so there is one
  // owner; individual commands still carry their hint for display.
  onMount(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const ctrl = event.ctrlKey || event.metaKey;
      if (ctrl && event.shiftKey && (event.key === "P" || event.key === "p")) {
        event.preventDefault();
        openCommandPalette();
      } else if (ctrl && event.shiftKey && (event.key === "F" || event.key === "f")) {
        event.preventDefault();
        showView("search");
      } else if (ctrl && !event.shiftKey && (event.key === "P" || event.key === "p")) {
        event.preventDefault();
        openQuickOpen();
      } else if (ctrl && !event.shiftKey && (event.key === "B" || event.key === "b")) {
        event.preventDefault();
        toggleSideBar();
      } else if (ctrl && !event.shiftKey && (event.key === "N" || event.key === "n")) {
        event.preventDefault();
        newUntitledDocument();
      } else if (ctrl && !event.shiftKey && (event.key === "S" || event.key === "s")) {
        event.preventDefault();
        void saveActiveDocument();
      } else if (ctrl && (event.key === "=" || event.key === "+")) {
        // `Ctrl+=`, `Ctrl++`, and `Ctrl+Shift+=` (which yields "+" on many
        // layouts) are all the same "zoom in" intent.
        event.preventDefault();
        zoomIn();
      } else if (ctrl && event.key === "-") {
        event.preventDefault();
        zoomOut();
      } else if (ctrl && event.key === "0") {
        event.preventDefault();
        resetZoom();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => window.removeEventListener("keydown", onKeyDown));
  });

  return (
    <div class="vibbi-shell">
      <TitleBar />

      <div class="vibbi-body">
        <nav class="vibbi-activitybar" aria-label="Activity Bar">
          <For each={VIEWS}>
            {(view) => (
              <button
                type="button"
                class="vibbi-activitybar-btn"
                classList={{
                  active: view.id === activeView() && sideBarOpen(),
                }}
                title={viewLabel(view.id)}
                aria-label={viewLabel(view.id)}
                onClick={() => selectView(view.id)}
              >
                <i class={`codicon codicon-${view.icon}`} aria-hidden="true" />
              </button>
            )}
          </For>
          <button
            type="button"
            class="vibbi-activitybar-btn"
            title="Browser"
            aria-label="Browser"
            onClick={() => {
              if (openBrowserPanel() === null) {
                notifyInfo("Cannot open a browser panel right now");
              }
            }}
          >
            <i class="codicon codicon-globe" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="vibbi-activitybar-btn"
            title="Chat"
            aria-label="Chat"
            onClick={() => openChatPanel()}
          >
            <i class="codicon codicon-comment-discussion" aria-hidden="true" />
          </button>
        </nav>

        <section class="vibbi-center" aria-label="Editor Area">
          <Dock />
        </section>
      </div>

      <div class="vibbi-statusbar">
        <span class="vibbi-statusbar-item">
          <i class="codicon codicon-git-branch" aria-hidden="true" />
          main
        </span>
        <span class="vibbi-statusbar-item">
          <i class="codicon codicon-error" aria-hidden="true" />0
          <i class="codicon codicon-warning" aria-hidden="true" />0
        </span>
        <span class="vibbi-statusbar-spacer" />
        <span>Ln 1, Col 1</span>
        <span>UTF-8</span>
        <span>Rust</span>
        <span
          class="vibbi-statusbar-item"
          title="UI zoom"
          onClick={() => resetZoom()}
        >
          {formatZoomPercent(zoom())}
        </span>
        <span class="vibbi-statusbar-item">
          <i class="codicon codicon-bell" aria-hidden="true" />
        </span>
      </div>

      <QuickOverlay />
      <Notifications />
      <ContextMenu />
      <ResizeHandles />
    </div>
  );
}
