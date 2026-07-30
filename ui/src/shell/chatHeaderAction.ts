// The dock's group-scoped "New Chat" header action: a Cursor-style, always-
// visible "+" affordance rendered in the right-hand header-action slot of the
// group that holds the chat tabs. dockview-core 7.0.4 calls the registered
// `createRightHeaderActionComponent` factory once per group, so this renderer
// shows its button only while its group contains a chat panel - tracked live
// through the group's add/remove-panel events, so the "+" follows the chat tabs
// if they are dragged, split, or re-docked. Clicking it opens a fresh
// conversation through the exported `newChatPanel()`, the same action the
// `chat.new` command runs, so the button and the palette stay in step.
import type {
  DockviewIDisposable,
  IDockviewGroupPanel,
  IGroupHeaderProps,
  IHeaderActionsRenderer,
} from "dockview-core";

import { newChatPanel } from "../services/chat";
import { isChatPanelId } from "../services/panelKind";

class ChatHeaderAction implements IHeaderActionsRenderer {
  private readonly root: HTMLElement;
  private readonly button: HTMLButtonElement;
  private group: IDockviewGroupPanel | null = null;
  private readonly subscriptions: DockviewIDisposable[] = [];

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-chat-header-actions";

    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.className = "vibbi-chat-new-action";
    this.button.title = "New Agent";
    this.button.setAttribute("aria-label", "New Agent");

    const glyph = document.createElement("i");
    glyph.className = "codicon codicon-add";
    glyph.setAttribute("aria-hidden", "true");
    this.button.append(glyph);

    this.button.addEventListener("click", () => {
      newChatPanel();
    });
    this.root.append(this.button);
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: IGroupHeaderProps): void {
    this.group = params.group;
    // Re-evaluate visibility whenever a panel enters or leaves this group, so
    // the "+" appears (and disappears) as chat tabs are docked in or out.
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

  // Shows the "+" only when this group holds at least one chat tab; every other
  // group renders the slot empty (and zero-height, so it takes no tab-bar room).
  private sync(): void {
    const isChatGroup =
      this.group?.panels.some((panel) => isChatPanelId(panel.id)) ?? false;
    this.root.hidden = !isChatGroup;
  }
}

// The factory dockview-core calls per group to build its right-header action.
// The group is read from `init`'s props rather than this argument, so the arg
// is intentionally unused.
export function createChatHeaderAction(): IHeaderActionsRenderer {
  return new ChatHeaderAction();
}
