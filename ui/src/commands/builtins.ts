// The workbench's live command registry and the real commands registered into
// it. Each command is a thin adapter from a name to a service call, so the
// palette, keybindings, and menus all invoke the same tested handlers. Add new
// user-facing actions here.
import { notifyInfo } from "../services/notifications";
import { resetLayout, focusPanel } from "../services/dock";
import { showQuickPick } from "../services/quickOpen";
import { toggleSideBar } from "../services/workbench";
import { CommandRegistry, type Command } from "./registry";

// The single registry instance the workbench uses.
export const commands = new CommandRegistry();

// Opens the command palette: a quick pick over every registered command,
// running the chosen one. Defined here (not in a component) so a keybinding or
// another command can invoke it.
export function openCommandPalette(): void {
  showQuickPick({
    placeholder: "Type a command name",
    items: commands.all().map((command) => ({
      id: command.id,
      label: command.category ? `${command.category}: ${command.title}` : command.title,
      description: command.keybinding,
    })),
    onAccept: (item) => {
      void commands.run(item.id);
    },
  });
}

// Opens the Ctrl+P quick-open switcher. Seeded with a placeholder list; real
// file open arrives in the filesystem milestone.
export function openQuickOpen(): void {
  showQuickPick({
    placeholder: "Go to file (placeholder)",
    items: [
      { id: "readme", label: "README.md", description: "workspace root" },
      { id: "cargo", label: "Cargo.toml", description: "workspace root" },
      { id: "shell", label: "Shell.tsx", description: "ui/src/shell" },
      { id: "panels", label: "panels.ts", description: "ui/src/shell" },
    ],
    onAccept: (item) => {
      notifyInfo(`Quick open is a placeholder - would open ${item.label}`);
    },
  });
}

// Registers all built-in commands. Idempotent: a second call (e.g. an HMR
// re-run of the shell) is a no-op rather than throwing on duplicate ids.
export function registerBuiltinCommands(): void {
  if (commands.has("workbench.showCommands")) {
    return;
  }
  const list: Command[] = [
    {
      id: "view.toggleSideBar",
      title: "Toggle Primary Side Bar",
      category: "View",
      keybinding: "Ctrl+B",
      run: () => toggleSideBar(),
    },
    {
      id: "view.resetLayout",
      title: "Reset Layout",
      category: "View",
      run: () => {
        resetLayout();
        notifyInfo("Layout reset to defaults", {
          action: { label: "OK", run: () => {} },
        });
      },
    },
    {
      id: "terminal.focus",
      title: "Focus Terminal Panel",
      category: "Terminal",
      run: () => {
        if (!focusPanel("terminal")) {
          notifyInfo("Terminal panel is not open");
        }
      },
    },
    {
      id: "workbench.showCommands",
      title: "Show All Commands",
      category: "Workbench",
      keybinding: "Ctrl+Shift+P",
      run: () => openCommandPalette(),
    },
    {
      id: "workbench.quickOpen",
      title: "Go to File...",
      category: "Workbench",
      keybinding: "Ctrl+P",
      run: () => openQuickOpen(),
    },
  ];

  for (const command of list) {
    commands.register(command);
  }
}
