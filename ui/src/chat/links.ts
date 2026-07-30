// External-link handling for the chat transcript. Under the Tauri CSP a raw
// external navigation must never replace the main app webview, so a click on an
// external link (http/https/mailto) is intercepted and handed to the system
// browser via the opener plugin. Relative/anchor links are left alone.
//
// The decision (`isExternalUrl`) is pure and DOM-free so it is unit tested
// without a webview; the delegated listener (`installExternalLinkOpener`) mirrors
// the copy-code delegation, covering every bubble now and after re-render.

// Schemes handed to the system browser. Anything else - a relative path,
// `#anchor`, `?query`, protocol-relative `//host`, or a smuggled scheme like
// `javascript:` (already dropped by link hardening) - is not external and is
// left to the webview's default handling.
const EXTERNAL_SCHEME = /^(?:https?|mailto):/i;

// Returns the cleaned URL when `href` is external (safe to open in the system
// browser), or null otherwise. Control characters are stripped first so a scheme
// cannot be smuggled past the test, and the caller acts on this returned value
// rather than the raw href so validation and action use the same string.
export function externalUrl(href: string): string | null {
  const cleaned = href.trim().replace(/[\u0000-\u001f\u007f-\u009f]/g, "");
  return EXTERNAL_SCHEME.test(cleaned) ? cleaned : null;
}

// True when `href` is an external URL to open in the system browser.
export function isExternalUrl(href: string): boolean {
  return externalUrl(href) !== null;
}

// Wires one delegated click handler under `root` that opens external links in
// the system browser instead of navigating the app webview. On an external-link
// click it prevents the in-webview navigation and forwards the URL to the opener
// plugin, imported lazily so the pure decision above stays independently testable
// and the plugin loads only when a link is actually followed.
export function installExternalLinkOpener(root: HTMLElement): void {
  root.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor) {
      return;
    }
    const href = anchor.getAttribute("href") ?? "";
    const url = externalUrl(href);
    if (url === null) {
      return;
    }
    event.preventDefault();
    void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(url));
  });
}
