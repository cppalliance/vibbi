// Live editor preferences that can be toggled at runtime and are persisted. Each
// is exposed as a Solid signal (so chrome can reflect its state) plus a
// CodeMirror compartment that new views seed from and open views reconfigure on
// change, so a toggle takes effect everywhere immediately and survives a restart.
//
// Currently: word wrap. The pattern generalizes to future editor settings.
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { createSignal } from "solid-js";

import { updateSettings } from "../services/settings";
import { allViews } from "./viewSync";

// Whether long lines wrap (VS Code `editor.wordWrap`); on by default.
const [wordWrap, setWordWrapSignal] = createSignal(true);
export { wordWrap };

// The editor font size in pixels (VS Code `editor.fontSize`), distinct from the
// whole-UI zoom. Clamped to a sane range on every change.
const DEFAULT_FONT_SIZE = 14;
const MIN_FONT_SIZE = 8;
const MAX_FONT_SIZE = 40;
const [fontSize, setFontSizeSignal] = createSignal(DEFAULT_FONT_SIZE);
export { fontSize };

// Whether inline AI completions auto-trigger after a typing pause (off by
// default, since each trigger is a real model call). When off, completions are
// manual-only (Alt+\).
const [inlineAiAuto, setInlineAiAutoSignal] = createSignal(false);
export { inlineAiAuto };

// The compartment carrying the word-wrap extension in every editor state, so it
// can be reconfigured per view without rebuilding the whole configuration.
const wordWrapCompartment = new Compartment();

// The compartment carrying the editor font-size theme.
const fontSizeCompartment = new Compartment();

// Clamps a requested font size to the supported range, rounded to whole pixels.
function clampFontSize(px: number): number {
  return Math.max(MIN_FONT_SIZE, Math.min(MAX_FONT_SIZE, Math.round(px)));
}

// The theme extension that sets the editor's font size.
function fontSizeTheme(px: number): Extension {
  return EditorView.theme({ "&": { fontSize: `${px}px` } });
}

// The compartment entry a new view includes for the current font size.
export function fontSizeField(): Extension {
  return fontSizeCompartment.of(fontSizeTheme(fontSize()));
}

// Sets the editor font size (clamped), reconfigures every open editor, and
// persists it.
export function setFontSize(px: number): void {
  const next = clampFontSize(px);
  setFontSizeSignal(next);
  for (const view of allViews()) {
    view.dispatch({ effects: fontSizeCompartment.reconfigure(fontSizeTheme(next)) });
  }
  void updateSettings({ editorFontSize: next });
}

// Sets auto inline completion on or off and persists it.
export function setInlineAiAuto(on: boolean): void {
  setInlineAiAutoSignal(on);
  void updateSettings({ inlineAiAuto: on });
}

// Flips auto inline completion (the "Toggle Auto Inline Completion" command).
export function toggleInlineAiAuto(): void {
  setInlineAiAuto(!inlineAiAuto());
}

// Font-size step commands.
export function increaseFontSize(): void {
  setFontSize(fontSize() + 1);
}
export function decreaseFontSize(): void {
  setFontSize(fontSize() - 1);
}
export function resetFontSize(): void {
  setFontSize(DEFAULT_FONT_SIZE);
}

// The extension for the current word-wrap state (line wrapping on, or nothing).
function wordWrapExtension(): Extension {
  return wordWrap() ? EditorView.lineWrapping : [];
}

// The compartment entry a newly created view includes; it reads the current
// setting so a view opened while wrap is off starts unwrapped.
export function wordWrapField(): Extension {
  return wordWrapCompartment.of(wordWrapExtension());
}

// Reconfigures the word-wrap compartment in every open editor to match `on`.
function reconfigureOpenViews(on: boolean): void {
  const extension: Extension = on ? EditorView.lineWrapping : [];
  for (const view of allViews()) {
    view.dispatch({ effects: wordWrapCompartment.reconfigure(extension) });
  }
}

// Seeds editor preferences (word wrap, font size) from the loaded settings at
// startup, and reconfigures any editor already open (the default-layout editors
// may be created before this runs) so the seed applies regardless of ordering.
// Does not persist (nothing changed from the user's perspective).
export function initEditorSettings(settings: {
  readonly wordWrap?: boolean;
  readonly editorFontSize?: number;
  readonly inlineAiAuto?: boolean;
}): void {
  const wrap = settings.wordWrap ?? true;
  const size = clampFontSize(settings.editorFontSize ?? DEFAULT_FONT_SIZE);
  setWordWrapSignal(wrap);
  setFontSizeSignal(size);
  setInlineAiAutoSignal(settings.inlineAiAuto ?? false);
  const wrapExtension: Extension = wrap ? EditorView.lineWrapping : [];
  for (const view of allViews()) {
    view.dispatch({
      effects: [
        wordWrapCompartment.reconfigure(wrapExtension),
        fontSizeCompartment.reconfigure(fontSizeTheme(size)),
      ],
    });
  }
}

// Sets word wrap on or off: updates the signal, reconfigures every open editor,
// and persists the preference.
export function setWordWrap(on: boolean): void {
  setWordWrapSignal(on);
  reconfigureOpenViews(on);
  void updateSettings({ wordWrap: on });
}

// Flips word wrap (the "Toggle Word Wrap" command / Alt+Z).
export function toggleWordWrap(): void {
  setWordWrap(!wordWrap());
}
