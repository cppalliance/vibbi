// The command registry: the typed catalogue of everything the workbench can do
// by name. A command pairs a stable id and a human title with a run handler;
// the palette lists commands, filters them, and invokes them purely through
// this surface. Keeping the registry free of Solid/DOM makes it unit testable
// and reusable (menus, keybindings, and the palette all read from it).
import { fuzzyFilter } from "./fuzzy";

// One invocable command. `id` is the stable programmatic name (e.g.
// "view.toggleSideBar"); `title` is what the user reads in the palette.
export interface Command {
  readonly id: string;
  readonly title: string;
  // Optional grouping label shown before the title (e.g. "View").
  readonly category?: string;
  // Optional human-readable keybinding hint (e.g. "Ctrl+Shift+P"); display only.
  readonly keybinding?: string;
  // The effect. May be async; the registry awaits it on `run`.
  readonly run: () => void | Promise<void>;
}

// A mutable, in-memory registry of commands keyed by id. Registration order is
// preserved so `all()` returns commands in the order they were added.
export class CommandRegistry {
  private readonly commands = new Map<string, Command>();

  // Registers a command. Throws if a command with the same id already exists,
  // so a duplicate id is caught at startup rather than silently shadowing.
  register(command: Command): void {
    if (this.commands.has(command.id)) {
      throw new Error(`duplicate command id: ${command.id}`);
    }
    this.commands.set(command.id, command);
  }

  // Removes a command by id. Returns whether one was present.
  unregister(id: string): boolean {
    return this.commands.delete(id);
  }

  // Looks up a command by exact id, or undefined when none is registered.
  get(id: string): Command | undefined {
    return this.commands.get(id);
  }

  // Whether a command with `id` is registered.
  has(id: string): boolean {
    return this.commands.has(id);
  }

  // Every registered command, in registration order.
  all(): Command[] {
    return [...this.commands.values()];
  }

  // Commands whose title (prefixed with any category) fuzzy-matches `query`,
  // ranked best-first. An empty query returns all commands in registration
  // order.
  filter(query: string): Command[] {
    return fuzzyFilter(this.all(), query, commandSearchKey);
  }

  // Runs a command by id. Rejects if no such command exists; otherwise awaits
  // the handler so a caller can await completion or catch a thrown error.
  async run(id: string): Promise<void> {
    const command = this.commands.get(id);
    if (!command) {
      throw new Error(`unknown command id: ${id}`);
    }
    await command.run();
  }
}

// The string a command is matched against: "Category: Title" when a category is
// present, else just the title. Exported for tests and reuse.
export function commandSearchKey(command: Command): string {
  return command.category ? `${command.category}: ${command.title}` : command.title;
}
