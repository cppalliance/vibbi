import { describe, expect, it, vi } from "vitest";

import { CommandRegistry, commandSearchKey, type Command } from "./registry";

function make(id: string, title: string, extra: Partial<Command> = {}): Command {
  return { id, title, run: () => {}, ...extra };
}

describe("CommandRegistry", () => {
  it("registers and looks up a command by id", () => {
    const registry = new CommandRegistry();
    const cmd = make("view.toggleSideBar", "Toggle Primary Side Bar");
    registry.register(cmd);
    expect(registry.get("view.toggleSideBar")).toBe(cmd);
    expect(registry.has("view.toggleSideBar")).toBe(true);
  });

  it("returns undefined for an unknown id", () => {
    const registry = new CommandRegistry();
    expect(registry.get("nope")).toBeUndefined();
    expect(registry.has("nope")).toBe(false);
  });

  it("throws when a duplicate id is registered", () => {
    const registry = new CommandRegistry();
    registry.register(make("a", "A"));
    expect(() => registry.register(make("a", "A again"))).toThrow(/duplicate/);
  });

  it("lists commands in registration order", () => {
    const registry = new CommandRegistry();
    registry.register(make("a", "Alpha"));
    registry.register(make("b", "Bravo"));
    registry.register(make("c", "Charlie"));
    expect(registry.all().map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("unregisters a command", () => {
    const registry = new CommandRegistry();
    registry.register(make("a", "Alpha"));
    expect(registry.unregister("a")).toBe(true);
    expect(registry.unregister("a")).toBe(false);
    expect(registry.has("a")).toBe(false);
  });

  it("filters by fuzzy title match, ranked best-first", () => {
    const registry = new CommandRegistry();
    registry.register(make("view.toggleSideBar", "Toggle Primary Side Bar"));
    registry.register(make("view.resetLayout", "Reset Layout"));
    registry.register(make("terminal.focus", "Focus Terminal Panel"));

    const result = registry.filter("reset");
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("view.resetLayout");
  });

  it("returns all commands for an empty filter", () => {
    const registry = new CommandRegistry();
    registry.register(make("a", "Alpha"));
    registry.register(make("b", "Bravo"));
    expect(registry.filter("")).toHaveLength(2);
  });

  it("matches against the category-prefixed key", () => {
    const registry = new CommandRegistry();
    registry.register(make("terminal.focus", "Focus Terminal Panel", { category: "Terminal" }));
    expect(registry.filter("Terminal: Focus")).toHaveLength(1);
  });

  it("runs a registered command", async () => {
    const registry = new CommandRegistry();
    const run = vi.fn();
    registry.register(make("a", "Alpha", { run }));
    await registry.run("a");
    expect(run).toHaveBeenCalledOnce();
  });

  it("rejects running an unknown command", async () => {
    const registry = new CommandRegistry();
    await expect(registry.run("missing")).rejects.toThrow(/unknown command/);
  });

  it("awaits an async command handler", async () => {
    const registry = new CommandRegistry();
    let done = false;
    registry.register(
      make("a", "Alpha", {
        run: async () => {
          await Promise.resolve();
          done = true;
        },
      }),
    );
    await registry.run("a");
    expect(done).toBe(true);
  });
});

describe("commandSearchKey", () => {
  it("prefixes the category when present", () => {
    expect(commandSearchKey(make("a", "Focus", { category: "Terminal" }))).toBe("Terminal: Focus");
  });

  it("is just the title without a category", () => {
    expect(commandSearchKey(make("a", "Focus"))).toBe("Focus");
  });
});
