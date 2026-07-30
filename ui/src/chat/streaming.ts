// Live incremental Markdown rendering for a streaming assistant turn, built on
// streaming-markdown (smd). smd is an append-only DOM renderer: it BUILDS nodes
// as text arrives and never re-injects an HTML string, so partial `**bold`, an
// unterminated ```fence, and a half-typed [link] simply BUFFER until they are
// disambiguated - they never flash as broken markup, and there is no growing
// sanitized-string re-`innerHTML` (the mXSS re-injection class this avoids).
//
// smd does NOT sanitize URLs and knows nothing of Shiki, so this module wraps
// smd's default renderer with two guards, then layers a finalized-DOM detector:
//   1. Attribute hardening: `href` is scheme-checked (only http(s)/mailto or
//      relative survive; `javascript:`, `data:`, and friends are dropped) and
//      every surviving link is forced to open safely (target=_blank, noopener).
//      `src` is dropped outright so a streamed `<img>` never fetches its URL
//      (images are stripped on finalize anyway).
//   2. Fence-close Shiki upgrade: a code block renders plain while its fence is
//      open, then, once it closes, is swapped for the trusted, sanitized Shiki
//      block from `markdown.ts` (reusing the one highlighter, once per block).
//   3. Detector safety net: after the turn finalizes, the panel runs DOMPurify
//      over the finished bubble; `detectSanitizerBreach` reports whether anything
//      was stripped, so the panel can fall back to the trusted atomic render.
//
// Everything here is framework-agnostic plain DOM (no Dockview, no Solid) and
// the pure pieces (`hardenUrl`, `createHardenedRenderer`, `detectSanitizerBreach`)
// are importable on their own for unit tests.
import {
  CODE_BLOCK,
  CODE_FENCE,
  HREF,
  SRC,
  default_renderer,
  parser,
  parser_end,
  parser_write,
  type Attr,
  type Default_Renderer,
  type Parser,
  type Token,
} from "streaming-markdown";
import DOMPurify from "dompurify";

import { highlightCodeBlock, sanitizeHtml } from "./markdown";

// Schemes a link URL may keep. Anything else (notably `javascript:`, `data:`,
// `vbscript:`, `file:`) is dropped. A scheme-less value (relative path,
// `#anchor`, `?query`, or a protocol-relative `//host`) carries no explicit
// scheme and is kept as-is.
const SAFE_SCHEME = /^(?:https?|mailto):$/i;

// Returns a safe form of an `href`/`src` value, or null when it must be dropped.
// Control characters are stripped first so a smuggled scheme (`java\tscript:`)
// cannot slip past the scheme test. A value that carries an explicit scheme is
// kept only when that scheme is allow-listed; a scheme-less value is relative
// and kept. smd never HTML-decodes, so the value is the literal URL text.
export function hardenUrl(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === "") {
    return null;
  }
  const stripped = trimmed.replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(stripped);
  if (scheme) {
    return SAFE_SCHEME.test(`${scheme[1]}:`) ? trimmed : null;
  }
  return trimmed;
}

// Wraps smd's `default_renderer` so URLs are hardened and closing code fences
// are reported to `onCodeClose` (with the just-finished `<pre>`). The DOM it
// builds is identical to the default renderer's apart from those two guards, so
// an atomic write and a chunked write of the same text yield the same tree.
export function createHardenedRenderer(
  root: HTMLElement,
  onCodeClose: (pre: HTMLElement) => void = () => {},
): Default_Renderer {
  const base = default_renderer(root);
  // The `<code>` elements that belong to fenced/indented blocks (not inline
  // code), so their close can trigger the Shiki upgrade. A WeakSet keeps this
  // from pinning detached nodes once a turn ends.
  const blockCode = new WeakSet<Element>();

  return {
    data: base.data,
    add_token(data, type: Token): void {
      base.add_token(data, type);
      if (type === CODE_FENCE || type === CODE_BLOCK) {
        const code = data.nodes[data.index];
        if (code) {
          blockCode.add(code);
        }
      }
    },
    end_token(data): void {
      // The node being closed is the current node, read BEFORE smd pops it.
      const closing = data.nodes[data.index];
      base.end_token(data);
      if (closing && blockCode.has(closing)) {
        const pre = closing.parentElement;
        if (pre) {
          onCodeClose(pre);
        }
      }
    },
    add_text: base.add_text,
    set_attr(data, type: Attr, value: string): void {
      if (type === SRC) {
        // smd only ever sets SRC on <img>. A live src makes the webview fetch
        // the URL immediately (a tracking beacon or internal-URL probe), and
        // the finalized render strips <img> anyway, so no src is ever set: the
        // image stays inert during streaming.
        return;
      }
      if (type === HREF) {
        const safe = hardenUrl(value);
        if (safe === null) {
          // Drop the dangerous URL; the element stays but is inert (an `<a>`
          // with no href renders as plain text).
          return;
        }
        base.set_attr(data, type, safe);
        const node = data.nodes[data.index] as HTMLElement | undefined;
        if (node && node.nodeName === "A") {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        }
        return;
      }
      base.set_attr(data, type, value);
    },
  };
}

// Runs the finalized bubble HTML back through the same DOMPurify profile the
// atomic render uses and reports whether any REAL construct was stripped. smd
// emits only a fixed safe node set, so a clean turn strips nothing; a genuine
// removal means a construct escaped the append-only guards (Chrome's detector
// pattern), and the panel should discard the live DOM and re-render from the
// trusted path. DOMPurify always records the wrapper `<body>` it parses into as
// a removal - a benign artifact, filtered out here, since model content can
// never produce a real `<body>` (smd never emits one) so any `<body>`/`<html>`
// in `removed` is that wrapper, not an attack.
export function detectSanitizerBreach(html: string): boolean {
  sanitizeHtml(html);
  return DOMPurify.removed.some((entry) => {
    const element = (entry as { element?: Node }).element;
    if (element && (element.nodeName === "BODY" || element.nodeName === "HTML")) {
      return false;
    }
    return true;
  });
}

// Drives one streaming assistant turn: `write` feeds each delta chunk to smd,
// `end` flushes the parser and waits for every in-flight fence-close upgrade,
// and `dispose` makes any still-pending upgrade a no-op so a torn-down panel
// never mutates a detached bubble. One controller per turn; created on the first
// chunk, ended on finalize, disposed on turn error or panel dispose.
export interface StreamController {
  write(chunk: string): void;
  end(): Promise<void>;
  dispose(): void;
}

export function createStreamController(root: HTMLElement): StreamController {
  let disposed = false;
  let ended = false;
  const pending: Promise<void>[] = [];

  const upgradeCodeBlock = (pre: HTMLElement): void => {
    const code = pre.querySelector("code");
    const text = code?.textContent ?? "";
    const info = code?.className ?? "";
    const swap = highlightCodeBlock(text, info).then((html) => {
      // Skip once the turn is torn down, or if the block was already removed
      // (e.g. the detector fell back to an atomic render): a parentless node's
      // `replaceWith` is a no-op, but bailing early avoids the wasted parse.
      if (disposed || pre.parentNode === null) {
        return;
      }
      const template = document.createElement("template");
      template.innerHTML = html;
      const next = template.content.firstElementChild;
      if (next) {
        pre.replaceWith(next);
      }
    });
    pending.push(swap);
  };

  const renderer = createHardenedRenderer(root, upgradeCodeBlock);
  const p: Parser = parser(renderer);

  return {
    write(chunk: string): void {
      if (disposed || ended || chunk === "") {
        return;
      }
      parser_write(p, chunk);
    },
    async end(): Promise<void> {
      if (disposed || ended) {
        return;
      }
      ended = true;
      parser_end(p);
      await Promise.all(pending);
    },
    dispose(): void {
      disposed = true;
    },
  };
}
