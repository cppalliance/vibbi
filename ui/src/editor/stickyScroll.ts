// Sticky scroll: pins the header lines of the scopes enclosing the top of the
// viewport to the top of the editor, so the current function/class signature
// stays visible while scrolling through a long body. Which symbols to pin is a
// pure decision (`stickyHeaders`, unit tested); the `StickyScroll` controller
// owns the DOM overlay and the CodeMirror scroll geometry.
import type { EditorView } from "@codemirror/view";

import { type OutlineSymbol, symbolKindIcon, symbolPathAtPosition } from "./lsp/outline";

// The scopes to pin for a given viewport top line: the symbols enclosing that
// line whose own header has scrolled above the viewport (start line strictly
// above the top line), outermost first. A scope whose header is still on screen
// is not pinned (it would duplicate the visible line).
export function stickyHeaders(
  symbols: readonly OutlineSymbol[],
  topLine: number,
): OutlineSymbol[] {
  return symbolPathAtPosition(symbols, topLine, 0).filter(
    (symbol) => symbol.range.startLine < topLine,
  );
}

// Owns the sticky-header overlay for one editor view. Recomputes on scroll and
// whenever the caller's symbols change; cleaned up (listener + DOM) on dispose.
export class StickyScroll {
  private readonly overlay: HTMLElement;
  private readonly view: EditorView;
  private readonly getSymbols: () => readonly OutlineSymbol[];
  private readonly onJump: (symbol: OutlineSymbol) => void;
  private readonly onScroll: () => void;

  constructor(
    host: HTMLElement,
    view: EditorView,
    getSymbols: () => readonly OutlineSymbol[],
    onJump: (symbol: OutlineSymbol) => void,
  ) {
    this.view = view;
    this.getSymbols = getSymbols;
    this.onJump = onJump;
    this.overlay = document.createElement("div");
    this.overlay.className = "vibbi-sticky-scroll";
    host.append(this.overlay);
    this.onScroll = () => this.update();
    view.scrollDOM.addEventListener("scroll", this.onScroll, { passive: true });
    this.update();
  }

  // Recomputes and repaints the pinned headers for the current scroll position.
  update(): void {
    // `lineBlockAtHeight` measures from the top of the content, so subtract the
    // content's top padding from the raw scroll offset to avoid an off-by-one at
    // a scroll boundary.
    const top = this.view.scrollDOM.scrollTop - this.view.documentPadding.top;
    const block = this.view.lineBlockAtHeight(top);
    const topLine = this.view.state.doc.lineAt(block.from).number - 1;
    const headers = stickyHeaders(this.getSymbols(), topLine);

    this.overlay.replaceChildren();
    // No pinned scopes: hide the overlay so it never intercepts clicks on the
    // editor's own top lines.
    this.overlay.style.display = headers.length === 0 ? "none" : "";
    for (const header of headers) {
      this.overlay.append(this.renderRow(header));
    }
  }

  // One pinned header row: the source text of the scope's opening line, clickable
  // to jump to the scope. The line text (not the symbol name) is shown so it
  // reads like the code, matching VS Code's sticky scroll.
  private renderRow(symbol: OutlineSymbol): HTMLElement {
    const row = document.createElement("button");
    row.type = "button";
    row.className = "vibbi-sticky-row";
    const glyph = document.createElement("i");
    glyph.className = `codicon codicon-${symbolKindIcon(symbol.kind)}`;
    glyph.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.className = "vibbi-sticky-text";
    text.textContent = this.lineText(symbol.range.startLine);
    row.append(glyph, text);
    row.addEventListener("click", () => this.onJump(symbol));
    return row;
  }

  // The trimmed text of a 0-based document line, or "" when out of range.
  private lineText(line0: number): string {
    const { doc } = this.view.state;
    const lineNumber = line0 + 1;
    if (lineNumber < 1 || lineNumber > doc.lines) {
      return "";
    }
    return doc.line(lineNumber).text.trim();
  }

  dispose(): void {
    this.view.scrollDOM.removeEventListener("scroll", this.onScroll);
    this.overlay.remove();
  }
}
