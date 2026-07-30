// The dock's group-scoped "new tab" header action: a Cursor-style, always-
// visible "+" affordance rendered in the right-hand header-action slot of a
// group. dockview-core 7.0.4 calls the registered factory once per group, so
// this single renderer shows its button only while its group holds a chat tab
// or a terminal tab, and it adapts the button's action and label to whichever
// kind the group holds. Visibility is tracked live through the group's
// add/remove-panel events, so the "+" follows the tabs if they are dragged,
// split, or re-docked. Clicking it opens a fresh conversation or terminal
// through the same exported services the `chat.new` / `terminal.new` commands
// run, so the button and the palette stay in step.
//
// A terminal group's "+" also carries a caret that opens a VS Code-style profile
// dropdown: each entry launches a new terminal with that shell profile, while
// the "+" itself launches the default profile.
import type {
  DockviewIDisposable,
  IDockviewGroupPanel,
  IGroupHeaderProps,
  IHeaderActionsRenderer,
} from "dockview-core";

import { newChatPanel } from "../services/chat";
import { isChatPanelId, isTerminalPanelId } from "../services/panelKind";
import { loadTerminalProfiles, newTerminalPanel } from "../services/terminal";

// One launchable profile in the "+" dropdown: a stable id and a display label.
interface ProfileMenuItem {
  readonly id: string;
  readonly label: string;
}

// One "+"-able tab kind: how to recognise a group holding it, what to do when
// its "+" is clicked, the accessible label, and - for kinds that offer a profile
// dropdown - how to load the profiles and launch a chosen one.
interface TabKind {
  readonly matches: (panelId: string) => boolean;
  readonly onNew: () => void;
  readonly label: string;
  // When present, the "+" gains a caret that opens a dropdown of these items;
  // choosing one calls `launch(item.id)`.
  readonly loadMenu?: () => Promise<readonly ProfileMenuItem[]>;
  readonly launch?: (id: string) => void;
}

// The kinds that earn a "+" in their group header, in priority order. A group
// belongs to at most one of these regions (chat, terminal), so the first match
// wins.
const TAB_KINDS: readonly TabKind[] = [
  {
    matches: isChatPanelId,
    onNew: (): void => {
      newChatPanel();
    },
    label: "New Agent",
  },
  {
    matches: isTerminalPanelId,
    onNew: (): void => {
      newTerminalPanel();
    },
    label: "New Terminal",
    loadMenu: (): Promise<readonly ProfileMenuItem[]> => loadTerminalProfiles(),
    launch: (id: string): void => {
      newTerminalPanel(id);
    },
  },
];

class TabHeaderAction implements IHeaderActionsRenderer {
  private readonly root: HTMLElement;
  private readonly button: HTMLButtonElement;
  // The dropdown caret and its menu, shown only for a kind that offers profiles.
  private readonly caret: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private group: IDockviewGroupPanel | null = null;
  private readonly subscriptions: DockviewIDisposable[] = [];
  // The action for the kind this group currently holds; null when it holds none
  // (the button is hidden then).
  private activeKind: TabKind | null = null;
  private menuOpen = false;
  // Bumps on every menu open so a slow profile load that resolves after the menu
  // was closed (or reopened) is ignored.
  private menuGeneration = 0;
  // Closes the menu when a pointer lands outside it; installed only while open.
  private readonly onDocumentPointerDown: (event: PointerEvent) => void;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-tab-header-actions";

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "vibbi-tab-new-action";

    const glyph = document.createElement("i");
    glyph.className = "codicon codicon-add";
    glyph.setAttribute("aria-hidden", "true");
    this.button.append(glyph);

    this.button.addEventListener("click", () => {
      this.activeKind?.onNew();
    });

    this.caret = document.createElement("button");
    this.caret.type = "button";
    this.caret.className = "vibbi-tab-profile-caret";
    this.caret.setAttribute("aria-haspopup", "menu");
    this.caret.setAttribute("aria-expanded", "false");
    this.caret.hidden = true;
    const chevron = document.createElement("i");
    chevron.className = "codicon codicon-chevron-down";
    chevron.setAttribute("aria-hidden", "true");
    this.caret.append(chevron);
    this.caret.addEventListener("click", () => this.toggleMenu());

    this.menu = document.createElement("div");
    this.menu.className = "vibbi-tab-profile-menu";
    this.menu.setAttribute("role", "menu");
    this.menu.hidden = true;
    this.menu.addEventListener("keydown", (event) => this.onMenuKeydown(event));

    this.onDocumentPointerDown = (event: PointerEvent): void => {
      const target = event.target;
      if (target instanceof Node && !this.root.contains(target)) {
        this.closeMenu();
      }
    };

    this.root.append(this.button, this.caret, this.menu);
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: IGroupHeaderProps): void {
    this.group = params.group;
    // Re-evaluate visibility whenever a panel enters or leaves this group, so
    // the "+" appears (and disappears) as chat or terminal tabs are docked in
    // or out.
    this.subscriptions.push(
      params.group.model.onDidAddPanel(() => this.sync()),
      params.group.model.onDidRemovePanel(() => this.sync()),
    );
    this.sync();
  }

  dispose(): void {
    this.closeMenu();
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
    this.subscriptions.length = 0;
    this.group = null;
  }

  // Shows the "+" only when this group holds a "+"-able tab kind, configured for
  // that kind; every other group renders the slot empty (and zero-height, so it
  // takes no tab-bar room). The profile caret shows only for a kind that offers
  // a dropdown (the terminal kind).
  private sync(): void {
    const panels = this.group?.panels ?? [];
    const kind =
      TAB_KINDS.find((candidate) =>
        panels.some((panel) => candidate.matches(panel.id)),
      ) ?? null;
    this.activeKind = kind;
    if (kind) {
      this.button.title = kind.label;
      this.button.setAttribute("aria-label", kind.label);
    }
    const hasMenu = kind?.loadMenu !== undefined;
    if (!hasMenu) {
      this.closeMenu();
    }
    this.caret.hidden = !hasMenu;
    if (hasMenu && kind) {
      const menuLabel = `Select Profile (${kind.label})`;
      this.caret.title = menuLabel;
      this.caret.setAttribute("aria-label", menuLabel);
    }
    this.root.hidden = kind === null;
  }

  private toggleMenu(): void {
    if (this.menuOpen) {
      this.closeMenu();
    } else {
      void this.openMenu();
    }
  }

  // Opens the profile dropdown, loading the current profiles and rendering one
  // menu item per profile, then focusing the first. A load that resolves after
  // the menu was closed or reopened is discarded via the generation token.
  private async openMenu(): Promise<void> {
    const kind = this.activeKind;
    if (!kind?.loadMenu || !kind.launch) {
      return;
    }
    const generation = (this.menuGeneration += 1);
    this.menuOpen = true;
    this.caret.setAttribute("aria-expanded", "true");
    this.menu.hidden = false;
    document.addEventListener("pointerdown", this.onDocumentPointerDown, true);

    const profiles = await kind.loadMenu();
    if (generation !== this.menuGeneration || !this.menuOpen) {
      return;
    }
    this.renderMenu(profiles, kind.launch);
  }

  // Builds the menu items for `profiles`, wiring each to `launch`, and focuses
  // the first. An empty list (a non-Tauri preview) shows a disabled note.
  private renderMenu(
    profiles: readonly ProfileMenuItem[],
    launch: (id: string) => void,
  ): void {
    this.menu.replaceChildren();
    if (profiles.length === 0) {
      const empty = document.createElement("div");
      empty.className = "vibbi-tab-profile-empty";
      empty.textContent = "No profiles available";
      this.menu.append(empty);
      return;
    }
    for (const profile of profiles) {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "vibbi-tab-profile-item";
      item.setAttribute("role", "menuitem");
      item.textContent = profile.label;
      item.addEventListener("click", () => {
        this.closeMenu();
        launch(profile.id);
      });
      this.menu.append(item);
    }
    this.menuItems()[0]?.focus();
  }

  private closeMenu(): void {
    if (!this.menuOpen) {
      return;
    }
    this.menuOpen = false;
    this.menu.hidden = true;
    this.menu.replaceChildren();
    this.caret.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", this.onDocumentPointerDown, true);
  }

  // Keyboard control while the menu is open: Escape closes and returns focus to
  // the caret; Up/Down move between items, wrapping at the ends.
  private onMenuKeydown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      this.closeMenu();
      this.caret.focus();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    event.preventDefault();
    const items = this.menuItems();
    if (items.length === 0) {
      return;
    }
    const active = document.activeElement;
    const current = items.findIndex((item) => item === active);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = (current + delta + items.length) % items.length;
    items[next]?.focus();
  }

  private menuItems(): HTMLButtonElement[] {
    return Array.from(
      this.menu.querySelectorAll<HTMLButtonElement>(".vibbi-tab-profile-item"),
    );
  }
}

// The factory dockview-core calls per group to build its right-header action.
// The group is read from `init`'s props rather than any argument.
export function createTabHeaderAction(): IHeaderActionsRenderer {
  return new TabHeaderAction();
}
