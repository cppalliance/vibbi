// The chat Dockview panel: a scrolling transcript over a bottom-pinned composer,
// styled with the Anysphere tokens so it reads like Cursor's chat pane. Dockview
// drives panel contents imperatively, so this is plain DOM (matching the editor,
// browser, and terminal panels), not a Solid component - which also keeps the
// reactive surface out of the dock.
//
// State lives in a single `ConversationState` advanced only through the pure
// reducer in `conversation.ts`; the DOM is reconciled from it. Streaming works
// by subscribing to `chat://delta` (filtered by conversation) and folding each
// event into the state, then updating the affected bubble - the in-flight
// assistant turn renders as plain (escaped) text while streaming and switches to
// sanitized Markdown once it finalizes. The listener disposes race-safely with
// the same disposed-before-resolve guard the Explorer and other panels use.
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { UnlistenFn } from "@tauri-apps/api/event";

import "./chat.css";
import {
  applyDelta,
  emptyConversation,
  finishStream,
  startTurn,
  toRequestMessages,
  type ConversationState,
  type Message,
} from "./conversation";
import { installCodeCopy, renderMarkdownHighlighted } from "./markdown";
import {
  DEFAULT_CONVERSATION_ID,
  cancelChat,
  getChatConfig,
  sendChat,
  setChatModel,
  subscribeChatDelta,
} from "../services/chat";

// A curated model list for the selector. The persisted model is merged in so
// the current selection is always present even if it is not one of these.
const MODEL_OPTIONS: readonly string[] = [
  "claude-opus-4-6",
  "claude-sonnet-4-5",
  "claude-haiku-4-5",
];

class ChatPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly transcript: HTMLElement;
  private readonly composer: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly modelSelect: HTMLSelectElement;

  private state: ConversationState = emptyConversation;
  private readonly conversationId = DEFAULT_CONVERSATION_ID;

  // The live bubble element per message id, so a streaming turn is updated in
  // place rather than rebuilding the whole transcript on every delta.
  private readonly bubbles = new Map<string, HTMLElement>();
  // The status a bubble was last rendered at, so Markdown is rendered once, on
  // the transition to `complete`, not re-parsed on every intermediate delta.
  private readonly renderedStatus = new Map<string, Message["status"]>();

  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  private idCounter = 0;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-chat-panel";

    this.transcript = document.createElement("div");
    this.transcript.className = "vibbi-chat-transcript";
    this.transcript.setAttribute("role", "log");
    this.transcript.setAttribute("aria-live", "polite");
    // Delegated copy-code handler for the Shiki code blocks rendered into the
    // transcript; one listener covers every bubble, now and after re-render.
    installCodeCopy(this.transcript);

    const composerWrap = document.createElement("form");
    composerWrap.className = "vibbi-chat-composer";

    this.composer = document.createElement("textarea");
    this.composer.className = "vibbi-chat-input";
    this.composer.rows = 1;
    this.composer.placeholder = "Ask anything. Enter to send, Shift+Enter for a new line.";
    this.composer.spellcheck = false;

    const controls = document.createElement("div");
    controls.className = "vibbi-chat-controls";

    this.modelSelect = document.createElement("select");
    this.modelSelect.className = "vibbi-chat-model";
    this.modelSelect.title = "Model";
    this.setModelOptions(MODEL_OPTIONS[0]);

    const spacer = document.createElement("span");
    spacer.className = "vibbi-chat-controls-spacer";

    this.stopButton = document.createElement("button");
    this.stopButton.type = "button";
    this.stopButton.className = "vibbi-chat-stop";
    this.stopButton.textContent = "Stop";

    this.sendButton = document.createElement("button");
    this.sendButton.type = "submit";
    this.sendButton.className = "vibbi-chat-send";
    this.sendButton.textContent = "Send";

    controls.append(this.modelSelect, spacer, this.stopButton, this.sendButton);
    composerWrap.append(this.composer, controls);
    this.root.append(this.transcript, composerWrap);

    composerWrap.addEventListener("submit", (event) => {
      event.preventDefault();
      void this.onSend();
    });
    this.composer.addEventListener("keydown", (event) => {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        void this.onSend();
      }
    });
    this.composer.addEventListener("input", () => this.autoGrow());
    this.stopButton.addEventListener("click", () => this.onStop());
    this.modelSelect.addEventListener("change", () => {
      void setChatModel(this.modelSelect.value);
    });

    this.applyStreamingUi();
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(_params: GroupPanelPartInitParameters): void {
    // Subscribe before anything can send, and route deltas into the state.
    void subscribeChatDelta(this.conversationId, (delta) => {
      this.setState(applyDelta(this.state, delta));
    }).then((un) => {
      // Disposed before the listen promise resolved: unsubscribe immediately
      // rather than leaking the listener.
      if (this.disposed) {
        un();
      } else {
        this.unlisten = un;
      }
    });

    void getChatConfig().then((config) => {
      if (!this.disposed && config) {
        this.setModelOptions(config.model);
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    // Stop any in-flight stream so the backend reaps its task and connection.
    if (this.state.streaming) {
      void cancelChat(this.conversationId);
    }
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
  }

  // Sends the composer's text: append the user turn + an empty in-flight
  // assistant turn, fire the request with the finished transcript, and record a
  // friendly inline error if the command is rejected (e.g. missing API key).
  private async onSend(): Promise<void> {
    const text = this.composer.value.trim();
    if (text === "" || this.state.streaming) {
      return;
    }
    const ids = { userId: this.nextId(), assistantId: this.nextId() };
    this.setState(startTurn(this.state, ids, text));
    this.composer.value = "";
    this.autoGrow();

    const messages = toRequestMessages(this.state);
    const error = await sendChat(this.conversationId, messages);
    if (error && !this.disposed) {
      this.setState(applyDelta(this.state, { type: "error", message: error }));
    }
  }

  // Stops streaming: cancel the backend task and finalize the partial turn
  // locally, since no `messageStop` will arrive after a cancel.
  private onStop(): void {
    if (!this.state.streaming) {
      return;
    }
    void cancelChat(this.conversationId);
    this.setState(finishStream(this.state));
  }

  // The single state-transition sink: store the new state, reconcile the DOM,
  // reflect the streaming UI, and keep the latest turn in view.
  private setState(next: ConversationState): void {
    this.state = next;
    this.reconcile();
    this.applyStreamingUi();
    this.scrollToLatest();
  }

  // Reconciles transcript bubbles from the message list: create new bubbles,
  // update changed ones. User turns are static; assistant turns update their
  // text while streaming and render sanitized Markdown once complete.
  private reconcile(): void {
    for (const message of this.state.messages) {
      let bubble = this.bubbles.get(message.id);
      if (!bubble) {
        bubble = this.createBubble(message);
        this.bubbles.set(message.id, bubble);
        this.transcript.append(bubble);
      }
      this.updateBubble(bubble, message);
    }
  }

  private createBubble(message: Message): HTMLElement {
    const bubble = document.createElement("div");
    bubble.className = `vibbi-chat-msg vibbi-chat-msg-${message.role}`;
    const body = document.createElement("div");
    body.className = "vibbi-chat-msg-body";
    bubble.append(body);
    return bubble;
  }

  // Updates one bubble to reflect its message. Rendering is idempotent per
  // status: Markdown is produced only on the streaming->complete transition.
  private updateBubble(bubble: HTMLElement, message: Message): void {
    const body = bubble.firstElementChild as HTMLElement;
    const last = this.renderedStatus.get(message.id);

    if (message.role === "user") {
      body.textContent = message.content;
      this.renderedStatus.set(message.id, message.status);
      return;
    }

    if (message.status === "error") {
      bubble.classList.add("vibbi-chat-msg-error");
      // Preserve any partial text, then show the error line beneath it.
      body.textContent = message.content;
      const notice = document.createElement("div");
      notice.className = "vibbi-chat-error";
      notice.textContent = message.error ?? "The chat request failed.";
      body.append(notice);
      this.renderedStatus.set(message.id, message.status);
      return;
    }

    if (message.status === "streaming") {
      // Plain, escaped text while streaming: safe, cheap, and never renders
      // half-formed Markdown. `textContent` cannot inject markup.
      body.textContent = message.content === "" ? "..." : message.content;
      this.renderedStatus.set(message.id, message.status);
      return;
    }

    // Complete: render sanitized Markdown once (on transition or first paint).
    // Mark it rendered up front so intervening reconciles do not re-enter, then
    // await the highlighter so a turn that finalized before init resolves still
    // ends highlighted instead of stuck on the plain streaming text.
    if (last !== "complete") {
      this.renderedStatus.set(message.id, message.status);
      const id = message.id;
      void renderMarkdownHighlighted(message.content).then((html) => {
        if (this.disposed) {
          return;
        }
        const target = this.bubbles.get(id)?.firstElementChild as HTMLElement | undefined;
        if (target) {
          target.innerHTML = html;
        }
      });
    }
  }

  // Enables/disables the composer controls to match the streaming state: Stop
  // shows only while streaming; Send is disabled meanwhile.
  private applyStreamingUi(): void {
    const streaming = this.state.streaming;
    this.stopButton.hidden = !streaming;
    this.sendButton.disabled = streaming;
  }

  // Rebuilds the model dropdown, ensuring `selected` is present and chosen.
  private setModelOptions(selected: string): void {
    const models = MODEL_OPTIONS.includes(selected)
      ? [...MODEL_OPTIONS]
      : [selected, ...MODEL_OPTIONS];
    this.modelSelect.replaceChildren(
      ...models.map((model) => {
        const option = document.createElement("option");
        option.value = model;
        option.textContent = model;
        option.selected = model === selected;
        return option;
      }),
    );
  }

  // Grows the input up to a few lines with its content, then scrolls.
  private autoGrow(): void {
    this.composer.style.height = "auto";
    this.composer.style.height = `${Math.min(this.composer.scrollHeight, 160)}px`;
  }

  // Keeps the latest turn in view as it streams.
  private scrollToLatest(): void {
    this.transcript.scrollTop = this.transcript.scrollHeight;
  }

  private nextId(): string {
    this.idCounter += 1;
    return `m${this.idCounter}`;
  }
}

// Factory for the Dockview "chat" component.
export function createChatPanel(): IContentRenderer {
  return new ChatPanel();
}
