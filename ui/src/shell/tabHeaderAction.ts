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
import type {
  DockviewIDisposable,
  IDockviewGroupPanel,
  IGroupHeaderProps,
  IHeaderActionsRenderer,
} from "dockview-core";

import { newChatPanel } from "../services/chat";
import { isChatPanelId, isTerminalPanelId } from "../services/panelKind";
import { newTerminalPanel } from "../services/terminal";

// One "+"-able tab kind: how to recognise a group holding it, what to do when
// its "+" is clicked, and the accessible label for the button.
interface TabKind {
  readonly matches: (panelId: string) => boolean;
  readonly onNew: () => void;
  readonly label: string;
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
  },
];

class TabHeaderAction implements IHeaderActionsRenderer {
  private readonly root: HTMLElement;
  private readonly button: HTMLButtonElement;
  private group: IDockviewGroupPanel | null = null;
  private readonly subscriptions: DockviewIDisposable[] = [];
  // The action for the kind this group currently holds; null when it holds none
  // (the button is hidden then).
  private activeKind: TabKind | null = null;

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
    this.root.append(this.button);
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
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
    this.subscriptions.length = 0;
    this.group = null;
  }

  // Shows the "+" only when this group holds a "+"-able tab kind, configured for
  // that kind; every other group renders the slot empty (and zero-height, so it
  // takes no tab-bar room).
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
    this.root.hidden = kind === null;
  }
}

// The factory dockview-core calls per group to build its right-header action.
// The group is read from `init`'s props rather than any argument.
export function createTabHeaderAction(): IHeaderActionsRenderer {
  return new TabHeaderAction();
}
