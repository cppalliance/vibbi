// A rendered-Markdown preview overlay for a markdown editor tab, toggled "on the
// file" from the editor panel. While shown it covers the (hidden) CodeMirror
// editor and renders the buffer's current text to sanitized HTML using the same
// offline markdown-it + DOMPurify + Shiki renderer the chat transcript uses -
// imported lazily so its weight stays out of the initial editor bundle.
//
// Read-only: the preview reflects the buffer at the moment it is shown; editing
// happens in source mode, and re-showing re-renders from the latest text.
import type { EditorView } from "@codemirror/view";

import { commands } from "../bindings";
import { resolveImageSrc } from "./markdownImages";

export class MarkdownPreview {
  private readonly host: HTMLElement;
  private readonly view: EditorView;
  // The backing file's path (undefined for an untitled buffer), used to anchor
  // relative image sources when resolving them to loadable data URIs.
  private readonly filePath: string | undefined;
  private element: HTMLElement | null = null;
  private visible = false;
  // Bumps per show() so a lazy render that resolves after a hide/dispose (or a
  // newer show) is discarded rather than painting stale HTML.
  private renderToken = 0;
  private disposed = false;

  constructor(host: HTMLElement, view: EditorView, filePath?: string) {
    this.host = host;
    this.view = view;
    this.filePath = filePath;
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
      const { renderMarkdownDocument } = await import("../chat/markdown");
      html = await renderMarkdownDocument(source);
    } catch (err) {
      // A failed chunk load or render must not leave a blank tab or an
      // unhandled rejection; show a small, trusted notice instead.
      console.warn("markdown preview failed to render", err);
      html = "<p>Preview failed to render.</p>";
    }
    if (this.disposed || !this.visible || token !== this.renderToken || !this.element) {
      return;
    }
    // `html` is sanitized by renderMarkdownDocument (markdown-it with raw HTML
    // off, then DOMPurify with an image-allowing allow-list) or the trusted
    // fallback above, so assigning it as markup is safe.
    this.element.innerHTML = html;
    void this.loadLocalImages(token);
  }

  // Rewrites each local image's `src` to a data URI read from disk (validated
  // against the workspace roots by the backend), so images stored beside the
  // Markdown file display. Remote and data sources are left for the browser to
  // load directly. Guarded by `token` so a resolve that finishes after a newer
  // render (or a hide/dispose) does not touch a stale or gone element.
  private async loadLocalImages(token: number): Promise<void> {
    const element = this.element;
    if (!element) {
      return;
    }
    const images = Array.from(element.querySelectorAll("img"));
    await Promise.all(
      images.map(async (image) => {
        const rawSrc = image.getAttribute("src");
        if (rawSrc === null) {
          return;
        }
        const resolved = resolveImageSrc(this.filePath, rawSrc);
        if (resolved === null) {
          return;
        }
        try {
          const dataUri = await commands.readImageDataUri(resolved);
          if (!this.disposed && this.visible && token === this.renderToken) {
            image.src = dataUri;
          }
        } catch (err) {
          // A missing or out-of-workspace image is expected (broken link, or a
          // path outside a root); leave the broken-image marker, do not throw.
          console.warn("markdown preview: could not load image", rawSrc, err);
        }
      }),
    );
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
