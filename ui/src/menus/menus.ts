// The menu-bar model: the single, pure description of the top-level menus and
// which registered command each item invokes. It is deliberately free of Solid
// and the DOM so it can be unit-tested (every referenced command id must exist
// in the registry) and so the menu bar and the command palette stay in sync -
// both are just views over the same command registry, keyed here by id.

// One entry in a menu: either a command reference (rendered with the command's
// title and keybinding, looked up from the registry at render time) or a
// separator line.
export type MenuItem = { readonly commandId: string } | { readonly separator: true };

// A top-level menu: a label shown in the bar and the items in its dropdown.
export interface Menu {
  readonly label: string;
  readonly items: readonly MenuItem[];
}

// Narrows a menu item to a command reference.
export function isCommandItem(
  item: MenuItem,
): item is { readonly commandId: string } {
  return "commandId" in item;
}

// The menu bar, left to right. Every `commandId` must be a command registered
// by `registerBuiltinCommands`; the test in menus.test.ts enforces that, so a
// menu can never point at a command that does not exist.
export const MENUS: readonly Menu[] = [
  {
    label: "File",
    items: [
      { commandId: "file.new" },
      { commandId: "workspace.addFolder" },
      { separator: true },
      { commandId: "file.save" },
      { separator: true },
      { commandId: "file.closeEditor" },
      { separator: true },
      { commandId: "app.exit" },
    ],
  },
  {
    label: "Edit",
    items: [{ commandId: "edit.findInFiles" }],
  },
  {
    label: "View",
    items: [
      { commandId: "view.toggleSideBar" },
      { commandId: "view.resetLayout" },
      { separator: true },
      { commandId: "browser.open" },
      { separator: true },
      { commandId: "view.toggleTheme" },
      { separator: true },
      { commandId: "view.zoomIn" },
      { commandId: "view.zoomOut" },
      { commandId: "view.resetZoom" },
      { separator: true },
      { commandId: "workbench.showCommands" },
      { commandId: "workbench.quickOpen" },
    ],
  },
  {
    label: "Terminal",
    items: [{ commandId: "terminal.new" }, { commandId: "terminal.focus" }],
  },
  {
    label: "Help",
    items: [{ commandId: "help.about" }],
  },
];

// Every command id referenced anywhere in the menu bar, in order. Used by the
// test that asserts each one is a registered command.
export function menuCommandIds(menus: readonly Menu[] = MENUS): string[] {
  return menus.flatMap((menu) =>
    menu.items.filter(isCommandItem).map((item) => item.commandId),
  );
}
