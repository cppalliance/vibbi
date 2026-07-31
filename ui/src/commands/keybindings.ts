// The keybinding registry: the single, data-driven map from key chords to
// command ids. A global keydown handler (Shell.tsx) normalizes each event to a
// chord string and dispatches the bound command through the same registry the
// palette and menus use, so a shortcut and its palette entry can never diverge.
//
// Chords are matched by physical key (event.code), which sidesteps the way
// Shift rewrites `event.key` (e.g. "5" -> "%", "`" -> "~") and keeps the chord
// stable regardless of that. The chord's textual form (Ctrl+Shift+P) matches
// the hints shown on the commands.
import { commands } from "./builtins";

// One default binding: a chord and the command id it runs.
export interface Keybinding {
  readonly chord: string;
  readonly command: string;
}

// The default keybindings. `Ctrl` means Ctrl or Cmd. Both `Ctrl+=` and
// `Ctrl+Shift+=` map to zoom-in, since "+" is Shift+"=" on most layouts.
export const KEYBINDINGS: readonly Keybinding[] = [
  { chord: "Ctrl+Shift+P", command: "workbench.showCommands" },
  { chord: "Ctrl+P", command: "workbench.quickOpen" },
  { chord: "Ctrl+G", command: "editor.gotoLine" },
  { chord: "Ctrl+Shift+O", command: "editor.gotoSymbol" },
  { chord: "Ctrl+H", command: "editor.replace" },
  { chord: "Ctrl+Shift+F", command: "edit.findInFiles" },
  { chord: "Ctrl+B", command: "view.toggleSideBar" },
  { chord: "Ctrl+J", command: "view.togglePanel" },
  { chord: "Ctrl+,", command: "preferences.open" },
  { chord: "F6", command: "workbench.focusNextPart" },
  { chord: "Shift+F6", command: "workbench.focusPreviousPart" },
  { chord: "Ctrl+Shift+B", command: "browser.open" },
  { chord: "Ctrl+N", command: "file.new" },
  { chord: "Ctrl+S", command: "file.save" },
  { chord: "Ctrl+W", command: "file.closeEditor" },
  { chord: "Ctrl+Shift+T", command: "file.reopenClosedEditor" },
  { chord: "Ctrl+\\", command: "workbench.action.splitEditorRight" },
  { chord: "Ctrl+=", command: "view.zoomIn" },
  { chord: "Ctrl+Shift+=", command: "view.zoomIn" },
  { chord: "Ctrl+-", command: "view.zoomOut" },
  { chord: "Ctrl+0", command: "view.resetZoom" },
  { chord: "Alt+Z", command: "view.toggleWordWrap" },
  { chord: "Alt+\\", command: "editor.triggerInlineCompletion" },
  { chord: "Ctrl+Shift+`", command: "terminal.new" },
  { chord: "Ctrl+Shift+5", command: "terminal.split" },
];

// Physical `event.code` values (beyond letters/digits) that map to a chord
// token. Symbols use their unshifted glyph so the chord is layout-stable. The
// numpad +/-/0 fold onto the main-row zoom chords so numeric-keypad zoom works
// like the main row.
const CODE_TOKENS: Readonly<Record<string, string>> = {
  Backquote: "`",
  Backslash: "\\",
  Comma: ",",
  Equal: "=",
  Minus: "-",
  NumpadAdd: "=",
  NumpadSubtract: "-",
  Numpad0: "0",
};

// Whether a chord token is a function key (F1-F12), which - unlike a letter or
// digit - is a shortcut even without a modifier, never typing.
function isFunctionKey(token: string): boolean {
  return /^F([1-9]|1[0-2])$/.test(token);
}

// The chord token for a physical key code, or null when it is not a bindable
// key (a bare modifier, an unmapped key).
function keyToken(code: string): string | null {
  if (/^Key[A-Z]$/.test(code)) {
    return code.slice(3);
  }
  if (/^Digit[0-9]$/.test(code)) {
    return code.slice(5);
  }
  if (isFunctionKey(code)) {
    return code;
  }
  return CODE_TOKENS[code] ?? null;
}

// The modifier fields a chord normalization reads off a keyboard event. A
// structural type so the pure normalizer can be unit-tested with plain objects.
export interface ChordEvent {
  readonly code: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

// Normalizes a keyboard event to a chord string (e.g. "Ctrl+Shift+P"), or null
// when it carries no bindable key or no Ctrl/Cmd/Alt modifier (a bare letter is
// typing, not a shortcut). Modifier order is fixed: Ctrl, Shift, Alt.
export function eventToChord(event: ChordEvent): string | null {
  const token = keyToken(event.code);
  if (!token) {
    return null;
  }
  const ctrl = event.ctrlKey || event.metaKey;
  // A bare letter/digit is typing, not a shortcut - it needs Ctrl/Cmd or Alt.
  // A function key (F6, etc.) is always a shortcut, so it is allowed on its own.
  if (!ctrl && !event.altKey && !isFunctionKey(token)) {
    return null;
  }
  const parts: string[] = [];
  if (ctrl) {
    parts.push("Ctrl");
  }
  if (event.shiftKey) {
    parts.push("Shift");
  }
  if (event.altKey) {
    parts.push("Alt");
  }
  parts.push(token);
  return parts.join("+");
}

// The command id bound to `chord`, or undefined when none is.
export function commandForChord(chord: string): string | undefined {
  return KEYBINDINGS.find((binding) => binding.chord === chord)?.command;
}

// Dispatches a keydown through the registry: normalizes it to a chord, runs the
// bound command if any, and reports whether it matched. The caller prevents the
// default only when this returns true, so unbound keys fall through untouched.
export function dispatchKeybinding(event: KeyboardEvent): boolean {
  const chord = eventToChord(event);
  if (!chord) {
    return false;
  }
  const command = commandForChord(chord);
  if (!command) {
    return false;
  }
  event.preventDefault();
  void commands.run(command);
  return true;
}
