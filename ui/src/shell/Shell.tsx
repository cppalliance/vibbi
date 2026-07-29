// The static app-shell frame. Everything except the center dock is plain Solid
// chrome: a menu bar, a left activity bar (icon rail), a primary side bar, and
// a status bar. The two pieces of chrome state (selected view, side-bar
// visibility) live in the workbench service so commands can toggle them too.
// This component also mounts the interaction surfaces (command palette, quick
// open, notifications, context menus) and owns the global keybindings.
import { For, Match, Show, Switch, onCleanup, onMount } from "solid-js";

import Dock from "./Dock";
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
import { openContextMenu } from "../services/contextMenu";
import { newUntitledDocument, saveActiveDocument } from "../services/editor";
import { addFolder } from "../services/fs";
import { notifyInfo } from "../services/notifications";
import { showQuickInput } from "../services/quickOpen";
import { activeView, showView, sideBarOpen, toggleSideBar } from "../services/workbench";

// The views the activity bar can select. Only Explorer has real intent for now;
// the rest are placeholders wired to the same selection mechanism.
const VIEWS = [
  { id: "explorer", label: "Explorer", icon: "\u{1F5C0}" },
  { id: "search", label: "Search", icon: "\u{1F50D}" },
  { id: "scm", label: "Source Control", icon: "\u{1F500}" },
  { id: "run", label: "Run and Debug", icon: "\u{25B7}" },
] as const;

type ViewId = (typeof VIEWS)[number]["id"];

export default function Shell() {
  registerBuiltinCommands();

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
      <div class="vibbi-menubar">
        <span class="vibbi-menubar-title">vibbi</span>
        <For each={["File", "Edit", "View", "Go", "Run", "Help"]}>
          {(item) => <span class="vibbi-menubar-item">{item}</span>}
        </For>
        <span class="vibbi-statusbar-spacer" />
        <button
          type="button"
          class="vibbi-menubar-cmd"
          title="Show All Commands (Ctrl+Shift+P)"
          onClick={() => openCommandPalette()}
        >
          {"\u2318 Commands"}
        </button>
      </div>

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
                {view.icon}
              </button>
            )}
          </For>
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
        <span>vibbi</span>
        <span class="vibbi-statusbar-spacer" />
        <span>Ln 1, Col 1</span>
        <span>UTF-8</span>
        <span>Rust</span>
      </div>

      <QuickOverlay />
      <Notifications />
      <ContextMenu />
    </div>
  );
}
