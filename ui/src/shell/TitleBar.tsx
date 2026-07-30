// The custom window titlebar for the frameless window (`decorations: false`).
// It is the thin top strip that hosts the existing HTML menu bar and, on the
// right, the window-control buttons (minimize, maximize/restore, close). The
// strip is a Tauri drag region (`data-tauri-drag-region`), so dragging any
// empty area moves the window - this only works because the `main` capability
// grants `core:window:allow-start-dragging`. The interactive children (menu
// buttons, control buttons) do not carry the attribute, so they stay clickable.
//
// Frameless windows have no native resize border, so ResizeHandles (a sibling
// in the shell) restores edge/corner resizing via `startResizeDragging`.
import { createSignal, onCleanup, onMount, type JSX } from "solid-js";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";

import { MenuBar } from "../menus/MenuBar";

export function TitleBar(): JSX.Element {
  const win = getCurrentWindow();
  const [maximized, setMaximized] = createSignal(false);

  // Keep the maximize/restore glyph in step with the actual window state, which
  // can change from double-clicking the drag region or the OS (snap, Win+Up).
  const sync = () => {
    void win.isMaximized().then(setMaximized);
  };

  onMount(() => {
    sync();
    let unlisten: UnlistenFn | undefined;
    let disposed = false;
    void win.onResized(() => sync()).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    onCleanup(() => {
      disposed = true;
      unlisten?.();
    });
  });

  return (
    <div class="vibbi-titlebar" data-tauri-drag-region>
      <MenuBar />
      <div class="vibbi-window-controls">
        <button
          type="button"
          class="vibbi-window-btn"
          title="Minimize"
          aria-label="Minimize"
          onClick={() => void win.minimize()}
        >
          <i class="codicon codicon-chrome-minimize" aria-hidden="true" />
        </button>
        <button
          type="button"
          class="vibbi-window-btn"
          title={maximized() ? "Restore" : "Maximize"}
          aria-label={maximized() ? "Restore" : "Maximize"}
          onClick={() => void win.toggleMaximize()}
        >
          <i
            class={`codicon ${maximized() ? "codicon-chrome-restore" : "codicon-chrome-maximize"}`}
            aria-hidden="true"
          />
        </button>
        <button
          type="button"
          class="vibbi-window-btn vibbi-window-btn-close"
          title="Close"
          aria-label="Close"
          onClick={() => void win.close()}
        >
          <i class="codicon codicon-chrome-close" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
