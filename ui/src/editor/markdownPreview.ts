// A rendered-Markdown preview overlay for a markdown editor tab, toggled "on the
// file" from the editor panel. While shown it covers the (hidden) CodeMirror
// editor and renders the buffer's current text to sanitized HTML using the same
// offline markdown-it + DOMPurify + Shiki renderer the chat transcript uses -
// imported lazily so its weight stays out of the initial editor bundle.
//
// Read-only: the preview reflects the buffer at the moment it is shown; editing
// happens in source mode, and re-showing re-renders from the latest text.
import type { EditorView } from "@codemirror/view";

export class MarkdownPreview {
  private readonly host: HTMLElement;
  private readonly view: EditorView;
  private element: HTMLElement | null = null;
  private visible = false;
  // Bumps per show() so a lazy render that resolves after a hide/dispose (or a
  // newer show) is discarded rather than painting stale HTML.
  private renderToken = 0;
  private disposed = false;

  constructor(host: HTMLElement, view: EditorView) {
    this.host = host;
    this.view = view;
  }

  // Whether the preview is currently shown.
  get showing(): boolean {
    return this.visible;
  }

  // Shows the preview: hides the editor and renders the buffer's current text
  // into the overlay. Safe to call repeatedly; each call re-renders.
  async show(): Promise<void> {
    this.visible = true;
    this.view.dom.style.display = "none";
    if (!this.element) {
      this.element = document.createElement("div");
      this.element.className = "vibbi-markdown-preview";
      this.host.append(this.element);
    }
    this.element.style.display = "";

    const source = this.view.state.doc.toString();
    const token = (this.renderToken += 1);
    let html: string;
    try {
      const { renderMarkdownHighlighted } = await import("../chat/markdown");
      html = await renderMarkdownHighlighted(source);
    } catch (err) {
      // A failed chunk load or render must not leave a blank tab or an
      // unhandled rejection; show a small, trusted notice instead.
      console.warn("markdown preview failed to render", err);
      html = "<p>Preview failed to render.</p>";
    }
    if (this.disposed || !this.visible || token !== this.renderToken || !this.element) {
      return;
    }
    // `html` is sanitized by renderMarkdownHighlighted (markdown-it with raw
    // HTML off, then DOMPurify) or the trusted fallback above, so assigning it
    // as markup is safe.
    this.element.innerHTML = html;
  }

  // Hides the preview and restores the editor.
  hide(): void {
    this.visible = false;
    if (this.element) {
      this.element.style.display = "none";
    }
    this.view.dom.style.display = "";
  }

  dispose(): void {
    this.disposed = true;
    this.element?.remove();
    this.element = null;
  }
}
