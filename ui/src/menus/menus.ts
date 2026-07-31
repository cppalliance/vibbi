// The menu-bar model: the single, pure description of the top-level menus and
// which registered command each item invokes. It is deliberately free of Solid
// and the DOM so it can be unit-tested (every referenced command id must exist
// in the registry) and so the menu bar and the command palette stay in sync -
// both are just views over the same command registry, keyed here by id.

// One entry in a menu: either a command reference (rendered with the command's
// title and keybinding, looked up from the registry at render time) or a
// separator line.
export type MenuItem = { readonly commandId: string } | { readonly separator: true };

// A top-level menu: a label shown in the bar, its keyboard mnemonic (the
// letter pressed with Alt to open it, and the character underlined while Alt is
// held), and the items in its dropdown. Mnemonics are declared explicitly here
// rather than derived, and are kept unique by the test in menus.test.ts.
export interface Menu {
  readonly label: string;
  readonly mnemonic: string;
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
    mnemonic: "F",
    items: [
      { commandId: "file.new" },
      { commandId: "workspace.addFolder" },
      { separator: true },
      { commandId: "preferences.open" },
      { separator: true },
      { commandId: "file.save" },
      { separator: true },
      { commandId: "file.closeEditor" },
      { commandId: "file.closeOtherEditors" },
      { commandId: "file.closeAllEditors" },
      { commandId: "file.reopenClosedEditor" },
      { separator: true },
      { commandId: "app.exit" },
    ],
  },
  {
    label: "Edit",
    mnemonic: "E",
    items: [
      { commandId: "editor.find" },
      { commandId: "editor.replace" },
      { commandId: "edit.findInFiles" },
      { separator: true },
      { commandId: "editor.toggleLineComment" },
      { commandId: "editor.toggleBlockComment" },
      { commandId: "editor.moveLineUp" },
      { commandId: "editor.moveLineDown" },
      { commandId: "editor.copyLineDown" },
      { commandId: "editor.deleteLine" },
      { separator: true },
      { commandId: "editor.action.rename" },
      { commandId: "editor.action.formatDocument" },
      { commandId: "editor.action.goToDefinition" },
      { commandId: "editor.action.findReferences" },
      { separator: true },
      { commandId: "editor.triggerInlineCompletion" },
    ],
  },
  {
    label: "Go",
    mnemonic: "G",
    items: [
      { commandId: "workbench.quickOpen" },
      { commandId: "editor.gotoSymbol" },
      { commandId: "editor.gotoLine" },
      { separator: true },
      { commandId: "editor.action.goToDefinition" },
      { commandId: "editor.action.findReferences" },
    ],
  },
  {
    label: "View",
    mnemonic: "V",
    items: [
      { commandId: "view.toggleSideBar" },
      { commandId: "view.togglePanel" },
      { commandId: "view.toggleActivityBar" },
      { commandId: "view.toggleStatusBar" },
      { commandId: "view.resetLayout" },
      { separator: true },
      { commandId: "workbench.action.splitEditorRight" },
      { commandId: "workbench.action.splitEditorDown" },
      { separator: true },
      { commandId: "browser.open" },
      { separator: true },
      { commandId: "view.toggleWordWrap" },
      { commandId: "view.toggleTheme" },
      { separator: true },
      { commandId: "editor.foldAll" },
      { commandId: "editor.unfoldAll" },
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
    mnemonic: "T",
    items: [{ commandId: "terminal.new" }, { commandId: "terminal.focus" }],
  },
  {
    label: "Help",
    mnemonic: "H",
    items: [{ commandId: "help.about" }],
  },
];

// The label of the menu whose mnemonic matches `key` (case-insensitive), or
// undefined when no menu claims that letter. Pure so Alt+<letter> resolution
// can be unit-tested without the DOM.
export function menuForMnemonic(
  menus: readonly Menu[],
  key: string,
): string | undefined {
  const lower = key.toLowerCase();
  return menus.find((menu) => menu.mnemonic.toLowerCase() === lower)?.label;
}

// The index of a menu's mnemonic character within its label (case-insensitive
// first occurrence), or -1 when the label does not contain it. Used to place
// the underline shown while Alt is held; the menus.test.ts guard keeps this
// non-negative for every menu.
export function mnemonicIndex(menu: Menu): number {
  return menu.label.toLowerCase().indexOf(menu.mnemonic.toLowerCase());
}

// Every command id referenced anywhere in the menu bar, in order. Used by the
// test that asserts each one is a registered command.
export function menuCommandIds(menus: readonly Menu[] = MENUS): string[] {
  return menus.flatMap((menu) =>
    menu.items.filter(isCommandItem).map((item) => item.commandId),
  );
}
