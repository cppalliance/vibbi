// The static app-shell frame: a menu bar and a status bar wrapped around the
// center dock. The Primary Side Bar (with the Activity Bar strip on top) now
// lives inside the dock (see SideBar.tsx / ActivityBar.tsx), so this frame owns
// only the menu bar, status bar, and interaction surfaces. The two pieces of
// chrome state (selected view, side-bar visibility) live in the workbench
// service so commands can toggle them too. This component also mounts the
// interaction surfaces (command palette, quick open, notifications, context
// menus) and owns the global keybindings.
import { createEffect, onCleanup, onMount, Show, type JSX } from "solid-js";

import Dock from "./Dock";
import { ResizeHandles } from "./ResizeHandles";
import { TitleBar } from "./TitleBar";
import "./shell.css";
import { registerBuiltinCommands } from "../commands/builtins";
import { dispatchKeybinding } from "../commands/keybindings";
import { ContextMenu } from "../components/ContextMenu";
import { Notifications } from "../components/Notifications";
import { QuickOverlay } from "../components/QuickOverlay";
import { initEditorSettings } from "../editor/editorSettings";
import { languageLabel } from "../editor/language";
import { diagnosticCounts, problemsByFile } from "../editor/lsp/diagnostics";
import { focusPanel, setSidebarTitle } from "../services/dock";
import { activeCursor, activeEditorDoc } from "../services/editor";
import { goToLine } from "../services/navigation";
import { initSettings } from "../services/settings";
import { initTheme } from "../services/theme";
import { activeView, statusBarVisible, viewLabel } from "../services/workbench";
import { formatZoomPercent, initZoom, resetZoom, zoom } from "../services/zoom";

export default function Shell(): JSX.Element {
  registerBuiltinCommands();

  // Live status-bar values derived from app state.
  const counts = (): { errors: number; warnings: number } =>
    diagnosticCounts(problemsByFile());
  const language = (): string => {
    const doc = activeEditorDoc();
    return doc ? languageLabel(doc.languageId) : "";
  };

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
    // Seed editor preferences (word wrap, font size) from persisted settings.
    void initSettings().then((saved) => initEditorSettings(saved));
  });

  // Global keybindings: one handler dispatches every chord through the
  // data-driven registry (see commands/keybindings.ts), which runs the bound
  // command. An unbound chord falls through untouched (e.g. to the menu bar's
  // Alt handling).
  onMount(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      dispatchKeybinding(event);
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

      <Show when={statusBarVisible()}>
      <div class="vibbi-statusbar" role="contentinfo" aria-label="Status Bar">
        <span class="vibbi-statusbar-item">
          <i class="codicon codicon-git-branch" aria-hidden="true" />
          main
        </span>
        <span
          class="vibbi-statusbar-item"
          title="Problems"
          onClick={() => focusPanel("problems")}
        >
          <i class="codicon codicon-error" aria-hidden="true" />
          {counts().errors}
          <i class="codicon codicon-warning" aria-hidden="true" />
          {counts().warnings}
        </span>
        <span class="vibbi-statusbar-spacer" />
        <span
          class="vibbi-statusbar-item"
          title="Go to Line/Column"
          role="button"
          tabindex="0"
          onClick={() => void goToLine()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              void goToLine();
            }
          }}
        >
          Ln {activeCursor().line}, Col {activeCursor().column}
        </span>
        <span>UTF-8</span>
        <span>{language()}</span>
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
      </Show>

      <QuickOverlay />
      <Notifications />
      <ContextMenu />
      <ResizeHandles />
    </div>
  );
}
