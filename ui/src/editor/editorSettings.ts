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

// The compartment carrying the word-wrap extension in every editor state, so it
// can be reconfigured per view without rebuilding the whole configuration.
const wordWrapCompartment = new Compartment();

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

// Seeds the word-wrap state from the loaded settings at startup. Also
// reconfigures any editor already open (the default-layout editors may be
// created before this runs), so the seed applies regardless of ordering. Does
// not persist (nothing changed from the user's perspective).
export function initEditorSettings(wrap: boolean): void {
  setWordWrapSignal(wrap);
  reconfigureOpenViews(wrap);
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
