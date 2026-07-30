// Opens a URL in the system browser via the Tauri opener plugin, never the app
// webview. Under the Tauri CSP a raw external navigation must not replace the
// main webview, so every external link (chat transcript links, terminal
// web-links) routes here. The plugin is imported lazily so non-Tauri previews
// and unit tests do not pull it in, and a failure degrades to a console warning
// rather than throwing - the same tolerance the other service bridges use.
export function openExternalUrl(url: string): void {
  void import("@tauri-apps/plugin-opener")
    .then(({ openUrl }) => openUrl(url))
    .catch((err) => console.warn("failed to open external url", err));
}
