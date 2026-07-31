// The workbench's live command registry and the real commands registered into
// it. Each command is a thin adapter from a name to a service call, so the
// palette, keybindings, and menus all invoke the same tested handlers. Add new
// user-facing actions here.
import { getCurrentWindow } from "@tauri-apps/api/window";

import { commands as ipc } from "../bindings";
import {
  findReferencesAction,
  formatDocumentAction,
  goToDefinitionAction,
  renameSymbolAction,
} from "../editor/lsp/actions";
import {
  decreaseFontSize,
  increaseFontSize,
  resetFontSize,
  toggleInlineAiAuto,
  toggleWordWrap,
} from "../editor/editorSettings";
import {
  editorCopyLineDown,
  editorCopyLineUp,
  editorDeleteLine,
  editorFoldAll,
  editorFoldAtCursor,
  editorIndentLess,
  editorIndentMore,
  editorMoveLineDown,
  editorMoveLineUp,
  editorToggleFold,
  editorUnfoldAll,
  editorUnfoldAtCursor,
  openEditorFind,
  openEditorReplace,
  toggleBlockCommentAction,
  toggleLineComment,
} from "../editor/editorActions";
import { triggerInlineCompletion } from "../editor/inlineAi";
import { collapseExplorer } from "../services/explorerState";
import { openBrowserPanel } from "../services/browser";
import { focusPart } from "../services/focusParts";
import { goToLine, goToSymbolInFile } from "../services/navigation";
import { newChatPanel } from "../services/chat";
import { notifyInfo } from "../services/notifications";
import { resetLayout } from "../services/dock";
import {
  closeActiveEditor,
  closeAllEditors,
  closeOtherEditors,
  newUntitledDocument,
  openFile,
  reopenClosedEditor,
  saveActiveDocument,
  splitActiveEditor,
} from "../services/editor";
import { addFolder, listFiles, roots } from "../services/fs";
import { fileQuickPickItem, filterFilesByPath } from "../services/quickOpenFiles";
import {
  newTerminalPanel,
  openTerminalPanel,
  splitTerminalPanel,
} from "../services/terminal";
import { showQuickPick } from "../services/quickOpen";
import { openSettingsPanel } from "../services/settingsPanel";
import { toggleTheme } from "../services/theme";
import { resetZoom, zoomIn, zoomOut } from "../services/zoom";
import {
  showView,
  toggleActivityBar,
  toggleBottomPanel,
  toggleSideBar,
  toggleStatusBar,
} from "../services/workbench";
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

// Opens the Ctrl+P "Go to File" switcher: a fuzzy-filtered quick pick over
// every file in the workspace roots. Accepting a row opens that file (its
// absolute path is the row id). Enumerating the files is async, so the picker
// is shown once the list is in hand; with no open root the list is empty and
// the picker prompts to open a folder.
export async function openQuickOpen(): Promise<void> {
  const files = await listFiles();
  const currentRoots = roots();
  showQuickPick({
    placeholder:
      files.length > 0 ? "Go to file" : "No files - open a folder first",
    items: files.map((path) => fileQuickPickItem(path, currentRoots)),
    // Match on the whole workspace-relative path, like VS Code / Cursor Ctrl+P.
    filter: filterFilesByPath,
    onAccept: (item) => {
      void openFile(item.id);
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
      id: "file.new",
      title: "New File",
      category: "File",
      keybinding: "Ctrl+N",
      run: () => {
        newUntitledDocument();
      },
    },
    {
      id: "file.save",
      title: "Save",
      category: "File",
      keybinding: "Ctrl+S",
      run: () => {
        void saveActiveDocument();
      },
    },
    {
      id: "file.closeEditor",
      title: "Close Editor",
      category: "File",
      keybinding: "Ctrl+W",
      run: () => {
        if (!closeActiveEditor()) {
          notifyInfo("No editor tab to close");
        }
      },
    },
    {
      id: "file.closeOtherEditors",
      title: "Close Other Editors",
      category: "File",
      run: () => {
        closeOtherEditors();
      },
    },
    {
      id: "file.closeAllEditors",
      title: "Close All Editors",
      category: "File",
      run: () => {
        closeAllEditors();
      },
    },
    {
      id: "file.reopenClosedEditor",
      title: "Reopen Closed Editor",
      category: "File",
      keybinding: "Ctrl+Shift+T",
      run: () => {
        if (!reopenClosedEditor()) {
          notifyInfo("No recently closed editor");
        }
      },
    },
    {
      id: "app.exit",
      title: "Exit",
      category: "File",
      run: () => {
        void getCurrentWindow().close();
      },
    },
    {
      id: "workspace.addFolder",
      title: "Add Folder to Workspace",
      category: "Workspace",
      run: () => {
        void addFolder();
      },
    },
    {
      id: "preferences.open",
      title: "Open Settings",
      category: "Preferences",
      keybinding: "Ctrl+,",
      run: () => openSettingsPanel(),
    },
    {
      id: "editor.find",
      title: "Find",
      category: "Edit",
      // Ctrl+F is handled inside the editor by CodeMirror's own search keymap;
      // this is display-only so the palette/menu can also open the panel.
      keybinding: "Ctrl+F",
      run: () => {
        if (!openEditorFind()) {
          notifyInfo("No editor to search");
        }
      },
    },
    {
      id: "editor.replace",
      title: "Replace",
      category: "Edit",
      keybinding: "Ctrl+H",
      run: () => {
        if (!openEditorReplace()) {
          notifyInfo("No editor to search");
        }
      },
    },
    {
      id: "edit.findInFiles",
      title: "Find in Files",
      category: "Edit",
      keybinding: "Ctrl+Shift+F",
      run: () => showView("search"),
    },
    {
      id: "explorer.collapseAll",
      title: "Collapse Folders in Explorer",
      category: "Explorer",
      run: () => {
        collapseExplorer();
        showView("explorer");
      },
    },
    {
      id: "editor.toggleLineComment",
      title: "Toggle Line Comment",
      category: "Editor",
      keybinding: "Ctrl+/",
      run: () => void toggleLineComment(),
    },
    {
      id: "editor.toggleBlockComment",
      title: "Toggle Block Comment",
      category: "Editor",
      keybinding: "Shift+Alt+A",
      run: () => void toggleBlockCommentAction(),
    },
    {
      id: "editor.moveLineUp",
      title: "Move Line Up",
      category: "Editor",
      keybinding: "Alt+Up",
      run: () => void editorMoveLineUp(),
    },
    {
      id: "editor.moveLineDown",
      title: "Move Line Down",
      category: "Editor",
      keybinding: "Alt+Down",
      run: () => void editorMoveLineDown(),
    },
    {
      id: "editor.copyLineUp",
      title: "Copy Line Up",
      category: "Editor",
      keybinding: "Shift+Alt+Up",
      run: () => void editorCopyLineUp(),
    },
    {
      id: "editor.copyLineDown",
      title: "Copy Line Down",
      category: "Editor",
      keybinding: "Shift+Alt+Down",
      run: () => void editorCopyLineDown(),
    },
    {
      id: "editor.deleteLine",
      title: "Delete Line",
      category: "Editor",
      keybinding: "Ctrl+Shift+K",
      run: () => void editorDeleteLine(),
    },
    {
      id: "editor.indentMore",
      title: "Indent Line",
      category: "Editor",
      keybinding: "Ctrl+]",
      run: () => void editorIndentMore(),
    },
    {
      id: "editor.indentLess",
      title: "Outdent Line",
      category: "Editor",
      keybinding: "Ctrl+[",
      run: () => void editorIndentLess(),
    },
    {
      id: "editor.foldAtCursor",
      title: "Fold",
      category: "Editor",
      keybinding: "Ctrl+Shift+[",
      run: () => void editorFoldAtCursor(),
    },
    {
      id: "editor.unfoldAtCursor",
      title: "Unfold",
      category: "Editor",
      keybinding: "Ctrl+Shift+]",
      run: () => void editorUnfoldAtCursor(),
    },
    {
      id: "editor.toggleFold",
      title: "Toggle Fold",
      category: "Editor",
      run: () => void editorToggleFold(),
    },
    {
      id: "editor.foldAll",
      title: "Fold All",
      category: "Editor",
      keybinding: "Ctrl+Alt+[",
      run: () => void editorFoldAll(),
    },
    {
      id: "editor.unfoldAll",
      title: "Unfold All",
      category: "Editor",
      keybinding: "Ctrl+Alt+]",
      run: () => void editorUnfoldAll(),
    },
    {
      id: "editor.action.rename",
      title: "Rename Symbol",
      category: "Editor",
      keybinding: "F2",
      run: () => {
        if (!renameSymbolAction()) {
          notifyInfo("No language server for the active editor");
        }
      },
    },
    {
      id: "editor.action.formatDocument",
      title: "Format Document",
      category: "Editor",
      keybinding: "Shift+Alt+F",
      run: () => {
        if (!formatDocumentAction()) {
          notifyInfo("No language server for the active editor");
        }
      },
    },
    {
      id: "editor.action.goToDefinition",
      title: "Go to Definition",
      category: "Editor",
      keybinding: "F12",
      run: () => {
        if (!goToDefinitionAction()) {
          notifyInfo("No language server for the active editor");
        }
      },
    },
    {
      id: "editor.action.findReferences",
      title: "Find All References",
      category: "Editor",
      keybinding: "Shift+F12",
      run: () => {
        if (!findReferencesAction()) {
          notifyInfo("No language server for the active editor");
        }
      },
    },
    {
      id: "view.toggleSideBar",
      title: "Toggle Primary Side Bar",
      category: "View",
      keybinding: "Ctrl+B",
      run: () => toggleSideBar(),
    },
    {
      id: "view.togglePanel",
      title: "Toggle Panel",
      category: "View",
      keybinding: "Ctrl+J",
      run: () => toggleBottomPanel(),
    },
    {
      id: "view.toggleStatusBar",
      title: "Toggle Status Bar Visibility",
      category: "View",
      run: () => toggleStatusBar(),
    },
    {
      id: "view.toggleActivityBar",
      title: "Toggle Activity Bar Visibility",
      category: "View",
      run: () => toggleActivityBar(),
    },
    {
      id: "workbench.focusNextPart",
      title: "Focus Next Part",
      category: "View",
      keybinding: "F6",
      run: () => focusPart(1),
    },
    {
      id: "workbench.focusPreviousPart",
      title: "Focus Previous Part",
      category: "View",
      keybinding: "Shift+F6",
      run: () => focusPart(-1),
    },
    {
      id: "workbench.action.splitEditorRight",
      title: "Split Editor Right",
      category: "View",
      keybinding: "Ctrl+\\",
      run: () => {
        if (!splitActiveEditor("right")) {
          notifyInfo("No editor to split");
        }
      },
    },
    {
      id: "workbench.action.splitEditorDown",
      title: "Split Editor Down",
      category: "View",
      run: () => {
        if (!splitActiveEditor("below")) {
          notifyInfo("No editor to split");
        }
      },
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
      id: "view.toggleWordWrap",
      title: "Toggle Word Wrap",
      category: "View",
      keybinding: "Alt+Z",
      run: () => toggleWordWrap(),
    },
    {
      id: "editor.fontSizeIncrease",
      title: "Increase Font Size",
      category: "Editor",
      run: () => increaseFontSize(),
    },
    {
      id: "editor.fontSizeDecrease",
      title: "Decrease Font Size",
      category: "Editor",
      run: () => decreaseFontSize(),
    },
    {
      id: "editor.fontSizeReset",
      title: "Reset Font Size",
      category: "Editor",
      run: () => resetFontSize(),
    },
    {
      id: "editor.triggerInlineCompletion",
      title: "Trigger Inline Completion",
      category: "Editor",
      keybinding: "Alt+\\",
      run: () => void triggerInlineCompletion(),
    },
    {
      id: "editor.toggleInlineAiAuto",
      title: "Toggle Auto Inline Completion",
      category: "Editor",
      run: () => toggleInlineAiAuto(),
    },
    {
      id: "view.toggleTheme",
      title: "Toggle Theme",
      category: "View",
      run: () => toggleTheme(),
    },
    {
      id: "view.zoomIn",
      title: "Zoom In",
      category: "View",
      keybinding: "Ctrl+=",
      run: () => zoomIn(),
    },
    {
      id: "view.zoomOut",
      title: "Zoom Out",
      category: "View",
      keybinding: "Ctrl+-",
      run: () => zoomOut(),
    },
    {
      id: "view.resetZoom",
      title: "Reset Zoom",
      category: "View",
      keybinding: "Ctrl+0",
      run: () => resetZoom(),
    },
    {
      id: "terminal.new",
      title: "New Terminal",
      category: "Terminal",
      keybinding: "Ctrl+Shift+`",
      run: () => {
        if (newTerminalPanel() === null) {
          notifyInfo("Cannot open a terminal right now");
        }
      },
    },
    {
      id: "terminal.split",
      title: "Split Terminal",
      category: "Terminal",
      keybinding: "Ctrl+Shift+5",
      run: () => {
        if (splitTerminalPanel() === null) {
          notifyInfo("Cannot split the terminal right now");
        }
      },
    },
    {
      id: "terminal.focus",
      title: "Focus Terminal Panel",
      category: "Terminal",
      run: () => {
        if (openTerminalPanel() === null) {
          notifyInfo("Terminal panel is not open");
        }
      },
    },
    {
      id: "browser.open",
      title: "Open Browser",
      category: "Browser",
      keybinding: "Ctrl+Shift+B",
      run: () => {
        if (openBrowserPanel() === null) {
          notifyInfo("Cannot open a browser panel right now");
        }
      },
    },
    {
      id: "chat.new",
      title: "New Agent",
      category: "Agent",
      run: () => {
        if (newChatPanel() === null) {
          notifyInfo("Cannot open an agent panel right now");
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
    {
      id: "editor.gotoLine",
      title: "Go to Line/Column...",
      category: "Go",
      keybinding: "Ctrl+G",
      run: () => void goToLine(),
    },
    {
      id: "editor.gotoSymbol",
      title: "Go to Symbol in Editor...",
      category: "Go",
      keybinding: "Ctrl+Shift+O",
      run: () => void goToSymbolInFile(),
    },
    {
      id: "help.about",
      title: "About vibbi",
      category: "Help",
      run: async () => {
        try {
          const info = await ipc.appVersion();
          notifyInfo(`${info.name} ${info.version}`);
        } catch {
          notifyInfo("vibbi");
        }
      },
    },
  ];

  for (const command of list) {
    commands.register(command);
  }
}
