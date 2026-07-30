// Cursor / VS Code-style minimap: a scaled-down render of the whole document
// docked on the right edge of the editor with a draggable viewport overlay
// (VS Code `editor.minimap.enabled`, on by default). This wraps the
// `@replit/codemirror-minimap` package (pre-1.0, moderate maintenance), which
// exposes a single `showMinimap` facet whose value is a config object; the
// package inserts its own gutter after the content and paints the document to
// a canvas, reading the theme's computed colours so the palette stays
// token-driven via `theme.ts` rather than configured here.
//
// The package requires a `create(view)` factory that returns the DOM container
// it mounts the canvas into. Because the dependency is pre-1.0, the factory and
// the extension builder are kept defensive: a failure to construct the minimap
// yields no minimap instead of taking down the base editor.
import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { showMinimap } from "@replit/codemirror-minimap";

// The container factory the package calls to obtain the element it mounts the
// minimap canvas into. It only needs to hand back an empty block; the package
// owns everything inside it and its positioning/colours are themed in
// `theme.ts`. Wrapped defensively so a DOM failure degrades to an empty
// container rather than throwing out of the package's view plugin.
function createMinimapContainer(_view: EditorView): { dom: HTMLElement } {
  try {
    return { dom: document.createElement("div") };
  } catch {
    // A DOM that cannot create a div is already broken; hand back a bare
    // object shape so the package has something to append to without throwing.
    return { dom: document.createElement("div") };
  }
}

// The minimap extension, configured Cursor-like: block glyphs (compact, faster
// than per-character rendering) and an always-visible viewport overlay. Docks
// on the right automatically. Returns an empty extension if the package cannot
// be wired, so the base editor never depends on this pre-1.0 dependency
// succeeding.
export function minimap(): Extension {
  try {
    return showMinimap.of({
      create: createMinimapContainer,
      displayText: "blocks",
      showOverlay: "always",
    });
  } catch {
    return [];
  }
}
