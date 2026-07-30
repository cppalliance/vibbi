// Vertical column rulers (VS Code `editor.rulers`): thin vertical guide lines
// drawn at fixed character columns, off by default (an empty column list, the
// VS Code / Cursor default). vibbi has no ruler extension and the community
// packages are low-provenance, so this is a tiny in-repo `ViewPlugin` following
// the documented CodeMirror 6 pattern (absolutely-positioned lines in the
// scroller, repositioned on geometry change).
//
// The file is split so the maths stays testable:
//   1. `rulerOffsets`, a PURE, DOM-free helper that maps character columns to
//      pixel x-offsets (`baseOffset + column * charWidth`). This is the
//      unit-tested core.
//   2. A thin `ViewPlugin` that measures the live geometry (character width,
//      the content's left inset past the gutter) and feeds those numbers to the
//      pure helper to place the line elements. The line colour lives in
//      `tokens.css` (`--editor-ruler`) and is wired through `theme.ts`; this
//      module never names a colour.
import type { Extension } from "@codemirror/state";
import {
  ViewPlugin,
  type EditorView,
  type PluginValue,
  type ViewUpdate,
} from "@codemirror/view";

// Pixel x-offset for each ruler column, measured from the same origin as
// `baseOffset` (the content's left inset: gutter width plus content padding).
// `x = baseOffset + column * charWidth`. An empty column list yields no
// offsets, so nothing renders; column 0 lands exactly on `baseOffset` and large
// columns scale linearly. Pure and DOM-free for unit testing.
export function rulerOffsets(
  columns: readonly number[],
  charWidth: number,
  baseOffset = 0,
): number[] {
  return columns.map((column) => baseOffset + column * charWidth);
}

// One ruler line: the character column it marks and the DOM element that draws
// it. The element is styled (border colour) via the `.cm-ruler` rule in
// `theme.ts`; the plugin only sets geometry (position, left, height).
interface Ruler {
  readonly column: number;
  readonly dom: HTMLElement;
}

// The content's left inset relative to the scroller: how far the first text
// column sits from the scroller's left edge (gutter width plus content
// padding), accounting for any horizontal scroll so the lines stay pinned to
// their columns. Kept out of `rulerOffsets` because it is a live DOM
// measurement, not part of the column-to-pixel maths.
function contentLeftInset(view: EditorView): number {
  const scrollerLeft = view.scrollDOM.getBoundingClientRect().left;
  const contentLeft = view.contentDOM.getBoundingClientRect().left;
  return contentLeft - scrollerLeft + view.scrollDOM.scrollLeft;
}

class RulersPlugin implements PluginValue {
  private readonly rulers: readonly Ruler[];

  constructor(
    view: EditorView,
    columns: readonly number[],
  ) {
    this.rulers = columns.map((column) => {
      const dom = view.scrollDOM.appendChild(document.createElement("div"));
      dom.className = "cm-ruler";
      dom.style.position = "absolute";
      dom.style.top = "0";
      dom.style.pointerEvents = "none";
      return { column, dom };
    });
    this.measure(view);
  }

  update(update: ViewUpdate): void {
    if (update.geometryChanged || update.viewportChanged) {
      this.measure(update.view);
    }
  }

  private measure(view: EditorView): void {
    if (this.rulers.length === 0) {
      return;
    }
    const columns = this.rulers.map((ruler) => ruler.column);
    const offsets = rulerOffsets(
      columns,
      view.defaultCharacterWidth,
      contentLeftInset(view),
    );
    const height = `${view.contentHeight}px`;
    this.rulers.forEach((ruler, index) => {
      const left = offsets[index];
      if (left === undefined) {
        return;
      }
      ruler.dom.style.left = `${left}px`;
      ruler.dom.style.height = height;
    });
  }

  destroy(): void {
    for (const ruler of this.rulers) {
      ruler.dom.remove();
    }
  }
}

// Vertical column rulers at the given character `columns`. Defaults to no
// columns (VS Code `editor.rulers: []`), so the extension is inert until a
// caller supplies columns; the line colour is themed via `--editor-ruler`.
export function rulers(columns: readonly number[] = []): Extension {
  return ViewPlugin.define((view) => new RulersPlugin(view, columns));
}
