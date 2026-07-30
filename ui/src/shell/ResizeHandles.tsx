// Frameless windows (`decorations: false`) lose the native OS resize border,
// so the window would be stuck at its start size. These thin, invisible edge
// and corner handles restore resizing: each begins an OS-driven resize drag via
// `getCurrentWindow().startResizeDragging(<ResizeDirection>)` on pointer-down.
// This works only because the `main` capability grants
// `core:window:allow-start-resize-dragging`.
//
// The handles are a fixed overlay pinned to the viewport edges with a high
// z-index; the corners sit above the edges so diagonal resizing wins at the
// corners. `pointer-events` is enabled only on the handles themselves, so the
// rest of the UI is untouched.
import { For, type JSX } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";

// `ResizeDirection` is declared but not re-exported by the api package, so we
// mirror its literal union here; `startResizeDragging` accepts these strings.
type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

type Handle = { dir: ResizeDirection; cls: string };

const HANDLES: Handle[] = [
  { dir: "North", cls: "n" },
  { dir: "South", cls: "s" },
  { dir: "East", cls: "e" },
  { dir: "West", cls: "w" },
  { dir: "NorthWest", cls: "nw" },
  { dir: "NorthEast", cls: "ne" },
  { dir: "SouthWest", cls: "sw" },
  { dir: "SouthEast", cls: "se" },
];

export function ResizeHandles(): JSX.Element {
  const win = getCurrentWindow();

  const start = (event: PointerEvent, dir: ResizeDirection) => {
    // Only the primary (left) button initiates a resize drag.
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    void win.startResizeDragging(dir);
  };

  return (
    <div class="vibbi-resize-layer" aria-hidden="true">
      <For each={HANDLES}>
        {(handle) => (
          <div
            class={`vibbi-resize-handle vibbi-resize-${handle.cls}`}
            onPointerDown={(event) => start(event, handle.dir)}
          />
        )}
      </For>
    </div>
  );
}
