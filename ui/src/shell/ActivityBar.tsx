// The Activity Bar: a horizontal strip of icon buttons pinned to the top of the
// Primary Side Bar. Cursor's default places the activity bar above the side-bar
// tree (not as a vertical far-left rail), so the strip lives inside SideBar.tsx
// and is hidden together with the side bar when Ctrl+B collapses it. The view
// buttons drive the shared workbench view state (the same `activeView` the
// side-bar body switches on); the Browser and Chat buttons open their dock
// panels. Clicking the active view's icon collapses the side bar (VS Code
// behavior) via the pure `activityBarClick` decision.
import { For, type JSX } from "solid-js";

import { openBrowserPanel } from "../services/browser";
import { openChatPanel } from "../services/chat";
import { notifyInfo } from "../services/notifications";
import {
  activeView,
  showView,
  sideBarOpen,
  toggleSideBar,
  viewLabel,
  type ViewId,
} from "../services/workbench";
import { activityBarClick } from "./sidebarPanel";

// The views the activity bar can select. Only Explorer and Search have real
// intent for now; the rest select the same mechanism and render a placeholder.
// `icon` is a Codicon id (rendered as `codicon codicon-<icon>`); labels come
// from the workbench service so the activity bar and side-bar header agree.
const VIEWS = [
  { id: "explorer", icon: "files" },
  { id: "search", icon: "search" },
  { id: "scm", icon: "source-control" },
  { id: "outline", icon: "symbol-class" },
  { id: "run", icon: "debug-alt" },
] as const satisfies readonly { id: ViewId; icon: string }[];

export default function ActivityBar(): JSX.Element {
  // Clicking the active view's icon toggles the side bar, matching VS Code.
  const selectView = (id: ViewId): void => {
    if (activityBarClick(id, activeView(), sideBarOpen()) === "collapse") {
      toggleSideBar();
    } else {
      showView(id);
    }
  };

  return (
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
        title="Agent"
        aria-label="Agent"
        onClick={() => openChatPanel()}
      >
        <i class="codicon codicon-comment-discussion" aria-hidden="true" />
      </button>
    </nav>
  );
}
