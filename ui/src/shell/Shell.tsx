// The static app-shell frame. Everything except the center dock is plain Solid
// chrome: a menu bar, a left activity bar (icon rail), a primary side bar, and
// a status bar. The two pieces of chrome state (selected view, side-bar
// visibility) live in the workbench service so commands can toggle them too.
// This component also mounts the interaction surfaces (command palette, quick
// open, notifications, context menus) and owns the global keybindings.
import { For, Match, Show, Switch, onCleanup, onMount, type JSX } from "solid-js";

import Dock from "./Dock";
import { ResizeHandles } from "./ResizeHandles";
import { TitleBar } from "./TitleBar";
import "./shell.css";
import {
  openCommandPalette,
  openQuickOpen,
  registerBuiltinCommands,
} from "../commands/builtins";
import { ContextMenu } from "../components/ContextMenu";
import { Notifications } from "../components/Notifications";
import { QuickOverlay } from "../components/QuickOverlay";
import Explorer from "../explorer/Explorer";
import Search from "../search/Search";
import { openBrowserPanel } from "../services/browser";
import { openChatPanel } from "../services/chat";
import { openContextMenu } from "../services/contextMenu";
import { newUntitledDocument, saveActiveDocument } from "../services/editor";
import { addFolder } from "../services/fs";
import { notifyInfo } from "../services/notifications";
import { showQuickInput } from "../services/quickOpen";
import { initTheme } from "../services/theme";
import { activeView, showView, sideBarOpen, toggleSideBar, type ViewId } from "../services/workbench";
import { formatZoomPercent, initZoom, resetZoom, zoom, zoomIn, zoomOut } from "../services/zoom";

// The views the activity bar can select. Only Explorer has real intent for now;
// the rest are placeholders wired to the same selection mechanism. `icon` is a
// Codicon id (rendered as `codicon codicon-<icon>`), replacing the old emoji.
const VIEWS = [
  { id: "explorer", label: "Explorer", icon: "files" },
  { id: "search", label: "Search", icon: "search" },
  { id: "scm", label: "Source Control", icon: "source-control" },
  { id: "run", label: "Run and Debug", icon: "debug-alt" },
] as const satisfies readonly { id: ViewId; label: string; icon: string }[];

export default function Shell(): JSX.Element {
  registerBuiltinCommands();

  // Apply the persisted theme as early as possible so the shell paints in the
  // chosen theme; a first run (nothing persisted) resolves to the dark default.
  void initTheme();

  // Clicking the active view's icon toggles the side bar, matching VS Code.
  const selectView = (id: ViewId) => {
    if (id === activeView() && sideBarOpen()) {
      toggleSideBar();
    } else {
      showView(id);
    }
  };

  const activeLabel = () =>
    VIEWS.find((v) => v.id === activeView())?.label ?? "";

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

  // A context menu on the side bar. For the Explorer it offers adding a folder
  // to the workspace; the collapse item works from any view.
  const onSideBarContextMenu = (event: MouseEvent) => {
    openContextMenu(event, [
      {
        id: "explorer.addFolder",
        label: "Add Folder to Workspace...",
        run: () => void addFolder(),
      },
      {
        id: "explorer.newFile",
        label: "New File...",
        run: () => {
          void showQuickInput({
            prompt: "Name of the new file",
            placeholder: "example.txt",
          }).then((name) => {
            if (name) {
              notifyInfo(`Would create ${name}`);
            }
          });
        },
      },
      { id: "sep", separator: true },
      {
        id: "explorer.collapse",
        label: "Collapse Side Bar",
        run: () => toggleSideBar(),
      },
    ]);
  };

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
                title={view.label}
                aria-label={view.label}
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

        <Show when={sideBarOpen()}>
          <aside class="vibbi-sidebar" aria-label="Primary Side Bar">
            <div class="vibbi-sidebar-header">{activeLabel()}</div>
            <div
              class="vibbi-sidebar-body"
              onContextMenu={onSideBarContextMenu}
            >
              <Switch fallback={`${activeLabel()} view - placeholder`}>
                <Match when={activeView() === "explorer"}>
                  <Explorer />
                </Match>
                <Match when={activeView() === "search"}>
                  <Search />
                </Match>
              </Switch>
            </div>
          </aside>
        </Show>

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
