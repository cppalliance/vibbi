// The static app-shell frame. Everything except the center dock is plain Solid
// chrome: a menu bar, a left activity bar (icon rail), a primary side bar, and
// a status bar. Only two pieces of state are reactive - which side-bar view is
// selected, and whether the side bar is visible - so the reactive surface stays
// deliberately small. The editor area and bottom panel live inside <Dock/>.
import { For, Show, createSignal } from "solid-js";

import Dock from "./Dock";
import "./shell.css";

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
  const [activeView, setActiveView] = createSignal<ViewId>("explorer");
  const [sideBarOpen, setSideBarOpen] = createSignal(true);

  // Clicking the active view's icon toggles the side bar, matching VS Code.
  const selectView = (id: ViewId) => {
    if (id === activeView() && sideBarOpen()) {
      setSideBarOpen(false);
    } else {
      setActiveView(id);
      setSideBarOpen(true);
    }
  };

  const activeLabel = () =>
    VIEWS.find((v) => v.id === activeView())?.label ?? "";

  return (
    <div class="vibbi-shell">
      <div class="vibbi-menubar">
        <span class="vibbi-menubar-title">vibbi</span>
        <For each={["File", "Edit", "View", "Go", "Run", "Help"]}>
          {(item) => <span class="vibbi-menubar-item">{item}</span>}
        </For>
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
            <div class="vibbi-sidebar-body">
              {activeLabel()} view - placeholder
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
    </div>
  );
}
