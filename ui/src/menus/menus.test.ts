import { describe, expect, it } from "vitest";

import { commands, registerBuiltinCommands } from "../commands/builtins";
import { MENUS, menuCommandIds } from "./menus";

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
});
