// Thin Solid mount for the framework-agnostic `dockview-core`. Dockview owns
// its own DOM and state, so it is created imperatively once on mount and torn
// down on cleanup; no Solid signal tracks the dock's internals. This is the
// "vanilla dockview + thin Solid mount" path (see the design note in the PR).
import { createDockview, themeAbyss } from "dockview-core";
import type { DockviewApi } from "dockview-core";
import { onCleanup, onMount, type JSX } from "solid-js";
import "dockview-core/dist/styles/dockview.css";

import { buildDefaultLayout } from "./defaultLayout";
import { createTabHeaderAction } from "./tabHeaderAction";
import { createComponent } from "./panels";
import { loadLayout, migrateLayoutComponents, saveLayout } from "./layout";
import {
  addSidebarPanel,
  configureSidebarGroup,
  evictForeignSidebarPanels,
  hideSidebarHeader,
  needsSidebarPanel,
} from "./sidebarPanel";
import { lockChatGroups } from "../services/chat";
import { setDockApi } from "../services/dock";
import { attachEditorTracking } from "../services/editor";
import {
  clearEditorRestore,
  dropUnrestoredEditorPanels,
  prepareEditorRestore,
} from "../services/editorRestore";
import { lockTerminalGroups } from "../services/terminal";

export default function Dock(): JSX.Element {
  let host!: HTMLDivElement;

  onMount(() => {
    const api: DockviewApi = createDockview(host, {
      theme: themeAbyss,
      createComponent,
      // A Cursor-style "+" in the chat and terminal groups' tab bars. The
      // factory runs per group; the renderer shows the button only for the
      // group holding chat or terminal tabs and adapts its action to the kind
      // (see tabHeaderAction.ts).
      createRightHeaderActionComponent: createTabHeaderAction,
    });

    // Publish the live api so commands (reset layout, focus panel) can act on it.
    setDockApi(api);

    // Keep the document model in step with editor-tab activate/close events.
    const detachEditors = attachEditorTracking(api);

    // Restore the persisted layout, or lay out the defaults on first run.
    void loadLayout().then(async (serialized) => {
      if (serialized) {
        try {
          // Upgrade any panel a stale layout saved as a bare placeholder (the
          // Problems panel predates its real renderer) so returning users get it.
          migrateLayoutComponents(serialized);
          // Re-read every file-backed editor tab from disk BEFORE fromJSON, so
          // each restored editor panel resolves with its content already in hand
          // (no empty flash). Untitled or unreadable tabs read nothing here and
          // are dropped just below.
          await prepareEditorRestore(serialized);
          api.fromJSON(serialized);
          // Drop the restored editor panels whose file did not read back
          // (untitled buffers, or files since moved/deleted); the file-backed
          // ones were hydrated with their content by resolvePanelDocument. This
          // is what keeps an empty ghost tab from ever reappearing. Done before
          // the side bar reconcile so a layout of only editors still ends up
          // with the side bar.
          dropUnrestoredEditorPanels(api);
          // A layout persisted before the side bar was dockable has no
          // "sidebar" panel; add it back (fromJSON is synchronous, so the tree
          // is queryable immediately) so a returning user keeps their editors,
          // splits, and terminal and simply gains the docked side bar.
          // `addSidebarPanel` hides its group tab and configures it; for a
          // layout that already had the panel (persisted before the tab was
          // hidden) re-apply the hide and the lock/min-width so the restored
          // side bar has no closable tab and cannot be over-narrowed.
          if (needsSidebarPanel(api.panels.map((panel) => panel.id))) {
            addSidebarPanel(api);
          } else {
            hideSidebarHeader(api);
            configureSidebarGroup(api);
          }
          // Heal a bad saved layout: evict anything that wound up sharing the
          // side-bar group (e.g. a browser opened before the placement fix),
          // which would otherwise bury the activity bar and softlock the app.
          evictForeignSidebarPanels(api);
          // Lock every restored chat and terminal group so a dragged editor tab
          // cannot land among the agent conversations or in the terminal panel.
          lockChatGroups(api);
          lockTerminalGroups(api);
          return;
        } catch (err) {
          console.warn("failed to restore layout; using defaults", err);
          api.clear();
        } finally {
          // Release the re-read file contents whether restore succeeded or
          // threw, so a later reset or re-restore starts from a clean cache.
          clearEditorRestore();
        }
      }
      buildDefaultLayout(api);
    });

    // Persist after the dock settles. A short debounce coalesces the burst of
    // change events a drag/resize emits into a single write.
    let timer: number | undefined;
    const changeSub = api.onDidLayoutChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void saveLayout(api.toJSON()), 400);
    });

    onCleanup(() => {
      window.clearTimeout(timer);
      changeSub.dispose();
      detachEditors();
      setDockApi(null);
      api.dispose();
    });
  });

  return <div ref={host} class="vibbi-dock" />;
}
