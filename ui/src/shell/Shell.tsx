// The static app-shell frame: a menu bar and a status bar wrapped around the
// center dock. The Primary Side Bar (with the Activity Bar strip on top) now
// lives inside the dock (see SideBar.tsx / ActivityBar.tsx), so this frame owns
// only the menu bar, status bar, and interaction surfaces. The two pieces of
// chrome state (selected view, side-bar visibility) live in the workbench
// service so commands can toggle them too. This component also mounts the
// interaction surfaces (command palette, quick open, notifications, context
// menus) and owns the global keybindings.
import { createEffect, onCleanup, onMount, type JSX } from "solid-js";

import Dock from "./Dock";
import { ResizeHandles } from "./ResizeHandles";
import { TitleBar } from "./TitleBar";
import "./shell.css";
import {
  openCommandPalette,
  openQuickOpen,
  registerBuiltinCommands,
} from "../commands/builtins";
import { openBrowserPanel } from "../services/browser";
import { ContextMenu } from "../components/ContextMenu";
import { Notifications } from "../components/Notifications";
import { QuickOverlay } from "../components/QuickOverlay";
import { setSidebarTitle } from "../services/dock";
import {
  closeActiveEditor,
  newUntitledDocument,
  saveActiveDocument,
  splitActiveEditor,
} from "../services/editor";
import { newTerminalPanel, splitTerminalPanel } from "../services/terminal";
import { initTheme } from "../services/theme";
import { activeView, showView, toggleSideBar, viewLabel } from "../services/workbench";
import { formatZoomPercent, initZoom, resetZoom, zoom, zoomIn, zoomOut } from "../services/zoom";

export default function Shell(): JSX.Element {
  registerBuiltinCommands();

  // Apply the persisted theme as early as possible so the shell paints in the
  // chosen theme; a first run (nothing persisted) resolves to the dark default.
  void initTheme();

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
      } else if (ctrl && event.shiftKey && event.code === "Backquote") {
        // New Terminal (VS Code `Ctrl+Shift+` `). Matched by physical key code
        // because Shift rewrites `event.key` (backtick -> "~") on many layouts.
        event.preventDefault();
        newTerminalPanel();
      } else if (ctrl && event.shiftKey && event.code === "Digit5") {
        // Split Terminal (VS Code `Ctrl+Shift+5`). Matched by code since Shift
        // rewrites `event.key` ("5" -> "%").
        event.preventDefault();
        splitTerminalPanel();
      } else if (ctrl && event.shiftKey && (event.key === "B" || event.key === "b")) {
        // Open Browser (Cursor `Ctrl+Shift+B`). Ctrl+B (no Shift) toggles the
        // side bar, so this stays distinct.
        event.preventDefault();
        openBrowserPanel();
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
      } else if (ctrl && !event.shiftKey && (event.key === "W" || event.key === "w")) {
        event.preventDefault();
        closeActiveEditor();
      } else if (ctrl && !event.shiftKey && event.key === "\\") {
        // Split Editor (VS Code / Cursor `Ctrl+\`): a second view of the active
        // editor's document, side by side. Excludes Shift so `Ctrl+Shift+\`
        // (jump to matching bracket, a later binding) stays free.
        event.preventDefault();
        splitActiveEditor("right");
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
