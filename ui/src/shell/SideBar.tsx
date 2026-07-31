// The Primary Side Bar, hosted inside the Dockview grid (via SolidPanel) so it
// gets a real resize sash against the editor instead of a fixed-width aside. It
// renders the horizontal Activity Bar strip on top (Cursor's default position),
// a header naming the active view, and a `.vibbi-sidebar-body` scroll
// container - the exact class the Explorer's virtualizer resolves with
// `closest(".vibbi-sidebar-body")`, so the tree keeps working unchanged. The
// body switches between Explorer, Search, and a placeholder on the active view.
// The side-bar context menu lives here (moved out of Shell) since it acts on
// this surface.
import { Match, Show, Switch, type JSX } from "solid-js";

import ActivityBar from "./ActivityBar";
import Explorer from "../explorer/Explorer";
import Outline from "../outline/Outline";
import Search from "../search/Search";
import SourceControl from "../scm/SourceControl";
import { openContextMenu } from "../services/contextMenu";
import { addFolder } from "../services/fs";
import {
  activeView,
  activityBarVisible,
  toggleSideBar,
  viewLabel,
} from "../services/workbench";
import { sideBarViewKind } from "./sidebarPanel";

// A context menu on the side bar's empty area: add a folder to the workspace,
// or collapse the side bar. Per-entry actions (New File/Folder, Rename, Delete)
// live on the tree rows themselves (see Explorer.tsx), which know the target
// directory; a right-click on a row stops propagation so this menu is only the
// empty-area fallback.
function onSideBarContextMenu(event: MouseEvent): void {
  openContextMenu(event, [
    {
      id: "explorer.addFolder",
      label: "Add Folder to Workspace...",
      run: () => void addFolder(),
    },
    { id: "sep", separator: true },
    {
      id: "explorer.collapse",
      label: "Collapse Side Bar",
      run: () => toggleSideBar(),
    },
  ]);
}

export default function SideBar(): JSX.Element {
  const label = (): string => viewLabel(activeView());
  const kind = (): ReturnType<typeof sideBarViewKind> => sideBarViewKind(activeView());

  return (
    <div class="vibbi-sidebar-panel">
      <Show when={activityBarVisible()}>
        <ActivityBar />
      </Show>
      <div class="vibbi-sidebar-header">{label()}</div>
      <div class="vibbi-sidebar-body" onContextMenu={onSideBarContextMenu}>
        <Switch fallback={`${label()} view - placeholder`}>
          <Match when={kind() === "explorer"}>
            <Explorer />
          </Match>
          <Match when={kind() === "search"}>
            <Search />
          </Match>
          <Match when={kind() === "scm"}>
            <SourceControl />
          </Match>
          <Match when={kind() === "outline"}>
            <Outline />
          </Match>
        </Switch>
      </div>
    </div>
  );
}
