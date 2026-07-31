// Clipboard helper. Writing text goes through the webview's async Clipboard API
// (available in the Tauri WebView2 secure context); a failure is surfaced as a
// notification rather than thrown, so a copy action never breaks the caller.
import { notifyError, notifyInfo } from "./notifications";

// Copies `text` to the clipboard, showing a brief confirmation (`label`, e.g.
// "Path copied") on success or an error notification on failure.
export async function copyToClipboard(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    notifyInfo(label);
  } catch (error) {
    notifyError("Could not copy to the clipboard");
    console.warn("clipboard write failed", error);
  }
}
