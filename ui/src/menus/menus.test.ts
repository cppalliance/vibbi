import { describe, expect, it } from "vitest";

import { commands, registerBuiltinCommands } from "../commands/builtins";
import { MENUS, menuCommandIds, menuForMnemonic, mnemonicIndex } from "./menus";

describe("menu bar model", () => {
  // The load-bearing guard: every command referenced by the menu bar must be a
  // real registered command, so a menu can never point at a missing command.
  it("references only registered commands", () => {
    registerBuiltinCommands();
    for (const id of menuCommandIds()) {
      expect(commands.has(id), `menu references unknown command "${id}"`).toBe(
        true,
      );
    }
  });

  it("collects every command id in every menu", () => {
    const collected = menuCommandIds(MENUS);
    const inline = MENUS.flatMap((menu) =>
      menu.items.flatMap((item) => ("commandId" in item ? [item.commandId] : [])),
    );
    expect(collected).toEqual(inline);
    expect(collected.length).toBeGreaterThan(0);
  });

  // The load-bearing mnemonic guards: Alt+<letter> resolution relies on every
  // mnemonic being unique, and the underline relies on the mnemonic character
  // actually appearing in the label.
  it("gives every menu a unique mnemonic", () => {
    const mnemonics = MENUS.map((menu) => menu.mnemonic.toLowerCase());
    expect(new Set(mnemonics).size).toBe(mnemonics.length);
  });

  it("uses a mnemonic character that occurs in its label", () => {
    for (const menu of MENUS) {
      expect(
        mnemonicIndex(menu),
        `menu "${menu.label}" has mnemonic "${menu.mnemonic}" not in its label`,
      ).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("menuForMnemonic", () => {
  it("resolves a mnemonic to its menu label case-insensitively", () => {
    expect(menuForMnemonic(MENUS, "F")).toBe("File");
    expect(menuForMnemonic(MENUS, "f")).toBe("File");
    expect(menuForMnemonic(MENUS, "v")).toBe("View");
  });

  it("returns undefined for a letter no menu claims", () => {
    expect(menuForMnemonic(MENUS, "z")).toBeUndefined();
    expect(menuForMnemonic(MENUS, "")).toBeUndefined();
  });
});

describe("mnemonicIndex", () => {
  it("returns the position of the mnemonic in the label", () => {
    expect(mnemonicIndex({ label: "File", mnemonic: "F", items: [] })).toBe(0);
    expect(mnemonicIndex({ label: "View", mnemonic: "V", items: [] })).toBe(0);
    expect(mnemonicIndex({ label: "Terminal", mnemonic: "n", items: [] })).toBe(5);
  });

  it("returns -1 when the mnemonic is absent from the label", () => {
    expect(mnemonicIndex({ label: "File", mnemonic: "Z", items: [] })).toBe(-1);
  });
});
