// UI zoom service: scales the whole trusted webview (text, layout, and icons)
// via the Tauri webview zoom factor, matching VS Code's Ctrl+=/Ctrl+-/Ctrl+0.
// The pure factor math (clamp, step, format) is kept free of the DOM and Tauri
// so it unit-tests without a webview; the single effectful `applyZoom` is the
// only part that reaches the running webview. The chosen factor is a Solid
// signal (so the status bar reads it reactively) and is persisted through the
// shared settings store, re-applied on startup.
import { createSignal } from "solid-js";

import { getCurrentWebview } from "@tauri-apps/api/webview";

import { initSettings, updateSettings } from "./settings";

// The zoom factor range. 1.0 is 100% (no scaling); the bounds keep the UI
// legible at both ends and match a sane WebView2 zoom span.
export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3.0;
export const DEFAULT_ZOOM = 1.0;

// One zoom step, roughly 10%. Steps are rounded to two decimals so repeated
// stepping does not accumulate binary floating-point drift.
const ZOOM_STEP = 0.1;

// The direction of a single zoom step.
export type ZoomDirection = "in" | "out";

// Returns `factor` clamped to the supported range, falling back to the default
// for a non-finite input so a corrupt persisted value can never break zoom.
export function clampZoom(factor: number): number {
  if (!Number.isFinite(factor)) {
    return DEFAULT_ZOOM;
  }
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, factor));
}

// Returns the factor one step from `current` in `direction`, clamped to range.
// The result is rounded to two decimals so a chain of steps lands on clean
// percentages (e.g. 1.0 -> 1.1 -> 1.2) rather than drifting.
export function stepZoom(current: number, direction: ZoomDirection): number {
  const delta = direction === "in" ? ZOOM_STEP : -ZOOM_STEP;
  const stepped = Math.round((clampZoom(current) + delta) * 100) / 100;
  return clampZoom(stepped);
}

// Formats a zoom factor as a whole-percent label for display (e.g. "100%").
export function formatZoomPercent(factor: number): string {
  return `${Math.round(factor * 100)}%`;
}

const [zoom, setZoomSignal] = createSignal<number>(DEFAULT_ZOOM);

// The current zoom factor as a reactive accessor.
export { zoom };

// Imperative listeners notified after the zoom factor is applied to the webview.
// A zoom change does not alter CSS layout (getBoundingClientRect is unchanged),
// so nothing in the DOM fires a resize or layout event: consumers that map CSS
// pixels to window pixels (the embedded browser child webview, which is not
// itself zoomed) subscribe here to re-align when zoom changes.
type ZoomListener = (factor: number) => void;
const zoomListeners = new Set<ZoomListener>();

// Registers a zoom-change listener, returning an unsubscribe function.
export function onZoomChange(listener: ZoomListener): () => void {
  zoomListeners.add(listener);
  return () => {
    zoomListeners.delete(listener);
  };
}

function emitZoomChange(factor: number): void {
  for (const listener of zoomListeners) {
    listener(factor);
  }
}

// Applies `factor` to the trusted webview. This is the only zoom function that
// touches Tauri; the pure math above stays testable without a webview. Guarded
// by the caller (a plain browser preview has no webview backend).
async function applyZoom(factor: number): Promise<void> {
  await getCurrentWebview().setZoom(factor);
}

// Clamps, records, applies, and persists a new zoom factor. A webview failure
// (e.g. a non-Tauri preview) is swallowed to a warning so the signal and the
// persisted value stay consistent; persistence merges so it never clobbers
// other settings.
async function setZoom(factor: number): Promise<void> {
  const next = clampZoom(factor);
  setZoomSignal(next);
  try {
    await applyZoom(next);
  } catch (err) {
    console.warn("applyZoom failed", err);
  }
  emitZoomChange(next);
  void updateSettings({ zoom: next });
}

// Zooms in by one step.
export function zoomIn(): void {
  void setZoom(stepZoom(zoom(), "in"));
}

// Zooms out by one step.
export function zoomOut(): void {
  void setZoom(stepZoom(zoom(), "out"));
}

// Resets zoom to 100%.
export function resetZoom(): void {
  void setZoom(DEFAULT_ZOOM);
}

// Loads the persisted zoom factor (falling back to the default) and applies it
// to the webview. Call once at startup, after the shell has mounted so the
// webview is ready. Does not re-persist: it only restores what was saved.
export async function initZoom(): Promise<void> {
  const settings = await initSettings();
  const factor = clampZoom(settings.zoom ?? DEFAULT_ZOOM);
  setZoomSignal(factor);
  try {
    await applyZoom(factor);
  } catch (err) {
    console.warn("applyZoom failed", err);
  }
  emitZoomChange(factor);
}
