import { describe, expect, it } from "vitest";

import { registerBuiltinCommands, commands } from "./builtins";
import {
  KEYBINDINGS,
  commandForChord,
  eventToChord,
  type ChordEvent,
} from "./keybindings";

// Builds a ChordEvent with the given code and modifiers (all off by default).
function ev(code: string, mods: Partial<ChordEvent> = {}): ChordEvent {
  return {
    code,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...mods,
  };
}

describe("eventToChord", () => {
  it("normalizes a letter with Ctrl", () => {
    expect(eventToChord(ev("KeyP", { ctrlKey: true }))).toBe("Ctrl+P");
  });

  it("treats Cmd (meta) as Ctrl", () => {
    expect(eventToChord(ev("KeyB", { metaKey: true }))).toBe("Ctrl+B");
  });

  it("orders modifiers Ctrl, Shift, Alt", () => {
    expect(
      eventToChord(ev("KeyP", { ctrlKey: true, shiftKey: true })),
    ).toBe("Ctrl+Shift+P");
  });

  it("uses the physical key, immune to Shift rewriting", () => {
    // Shift+5 is "%", Shift+Backquote is "~" - the code-based token ignores that.
    expect(eventToChord(ev("Digit5", { ctrlKey: true, shiftKey: true }))).toBe(
      "Ctrl+Shift+5",
    );
    expect(
      eventToChord(ev("Backquote", { ctrlKey: true, shiftKey: true })),
    ).toBe("Ctrl+Shift+`");
    expect(eventToChord(ev("Backslash", { ctrlKey: true }))).toBe("Ctrl+\\");
    expect(eventToChord(ev("Equal", { ctrlKey: true }))).toBe("Ctrl+=");
  });

  it("folds numpad +/-/0 onto the main-row zoom chords", () => {
    expect(eventToChord(ev("NumpadAdd", { ctrlKey: true }))).toBe("Ctrl+=");
    expect(eventToChord(ev("NumpadSubtract", { ctrlKey: true }))).toBe("Ctrl+-");
    expect(eventToChord(ev("Numpad0", { ctrlKey: true }))).toBe("Ctrl+0");
  });

  it("returns null for a bare letter/digit (no Ctrl/Cmd/Alt) or an unmapped key", () => {
    expect(eventToChord(ev("KeyP"))).toBeNull();
    expect(eventToChord(ev("Digit5"))).toBeNull();
    expect(eventToChord(ev("ControlLeft", { ctrlKey: true }))).toBeNull();
  });

  it("treats a function key as a shortcut with or without modifiers", () => {
    expect(eventToChord(ev("F6"))).toBe("F6");
    expect(eventToChord(ev("F6", { shiftKey: true }))).toBe("Shift+F6");
    expect(eventToChord(ev("F12", { ctrlKey: true }))).toBe("Ctrl+F12");
  });
});

describe("commandForChord", () => {
  it("resolves a bound chord and rejects an unbound one", () => {
    expect(commandForChord("Ctrl+P")).toBe("workbench.quickOpen");
    expect(commandForChord("Ctrl+Shift+P")).toBe("workbench.showCommands");
    // A chord with no binding resolves to undefined.
    expect(commandForChord("Ctrl+Q")).toBeUndefined();
  });
});

describe("keybinding registry integrity", () => {
  it("every bound command id is a registered command", () => {
    registerBuiltinCommands();
    for (const binding of KEYBINDINGS) {
      expect(commands.has(binding.command)).toBe(true);
    }
  });

  it("no chord is bound to two different commands", () => {
    const byChord = new Map<string, string>();
    for (const binding of KEYBINDINGS) {
      const existing = byChord.get(binding.chord);
      // The same chord may repeat only if it maps to the same command.
      if (existing !== undefined) {
        expect(existing).toBe(binding.command);
      }
      byChord.set(binding.chord, binding.command);
    }
  });
});
