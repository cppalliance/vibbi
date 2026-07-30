// Pure geometry for positioning the embedded browser child webview.
//
// The panel measures its host with getBoundingClientRect, which reports CSS
// pixels in the main webview's layout. The webview zoom factor scales those CSS
// pixels into the window: a UI zoom of `scale` renders a CSS coordinate `c` at
// window pixel `c * scale`. The child webview is positioned in window logical
// pixels and is not itself zoomed, so its rect is the CSS rect scaled by the
// current zoom. Kept DOM-free so the scaling is unit-tested without a webview.
import type { PanelRect } from "../services/browser";

// Scales a CSS-pixel rectangle by the zoom factor into window logical pixels.
// Width and height are floored at 1 so a zero-sized host (before first layout)
// still yields a valid rectangle for the backend.
export function scaleRect(
  left: number,
  top: number,
  width: number,
  height: number,
  scale: number,
): PanelRect {
  return {
    x: left * scale,
    y: top * scale,
    width: Math.max(1, width * scale),
    height: Math.max(1, height * scale),
  };
}
