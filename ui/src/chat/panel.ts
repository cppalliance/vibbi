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
// assistant turn renders LIVE incremental Markdown through streaming-markdown
// (smd), which builds nodes append-only so partial `**bold`, open ```fences, and
// half-typed [links] buffer instead of flashing broken markup (see
// `streaming.ts`). On finalize the smd-built bubble is checked with a DOMPurify
// detector; a breach falls back to the trusted atomic render, and a turn that
// never streamed live also uses that atomic path. The listener and per-turn smd
// parsers dispose race-safely with the same disposed-before-resolve guard the
// Explorer and other panels use.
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
import { installExternalLinkOpener } from "./links";
import { renderMarkdownHighlighted } from "./markdown";
import { installCodeCopy } from "./copyCode";
import { createStreamController, detectSanitizerBreach, type StreamController } from "./streaming";
import { FollowController } from "./follow";
import { DEFAULT_MODEL, modelOptionsFor } from "./modelSelect";
import {
  DEFAULT_CONVERSATION_ID,
  cancelChat,
  getChatConfig,
  sendChat,
  setChatModel,
  subscribeChatDelta,
} from "../services/chat";

class ChatPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly transcript: HTMLElement;
  private readonly content: HTMLElement;
  private readonly anchor: HTMLElement;
  private readonly jumpButton: HTMLButtonElement;
  private readonly composer: HTMLTextAreaElement;
  private readonly sendButton: HTMLButtonElement;
  private readonly stopButton: HTMLButtonElement;
  private readonly modelSelect: HTMLSelectElement;

  private state: ConversationState = emptyConversation;
  // Derived from the Dockview panel id in `init`, so each chat tab is its own
  // conversation and streaming deltas (filtered by this id) never cross wires.
  private conversationId = DEFAULT_CONVERSATION_ID;

  // The live bubble element per message id, so a streaming turn is updated in
  // place rather than rebuilding the whole transcript on every delta.
  private readonly bubbles = new Map<string, HTMLElement>();
  // The status a bubble was last rendered at, so the finalize step runs once, on
  // the transition to `complete`, not re-parsed on every intermediate delta.
  private readonly renderedStatus = new Map<string, Message["status"]>();

  // The live smd controller per streaming assistant turn, plus how much of the
  // turn's cumulative content it has already been fed. The panel's single state
  // sink hands it only the new suffix each delta, so smd sees the true chunks.
  private readonly streams = new Map<string, { controller: StreamController; fed: number }>();

  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  private idCounter = 0;

  // Keeps the latest turn in view unless the user scrolled up (see follow.ts).
  private readonly follow: FollowController;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-chat-panel";

    const transcriptWrap = document.createElement("div");
    transcriptWrap.className = "vibbi-chat-transcript-wrap";

    this.transcript = document.createElement("div");
    this.transcript.className = "vibbi-chat-transcript";
    this.transcript.setAttribute("role", "log");
    this.transcript.setAttribute("aria-live", "polite");

    this.content = document.createElement("div");
    this.content.className = "vibbi-chat-transcript-content";

    // The bottom sentinel: the sole scroll-anchor target, so appended content
    // keeps the viewport pinned to the bottom. Always the last child of content.
    this.anchor = document.createElement("div");
    this.anchor.className = "vibbi-chat-anchor";
    this.anchor.setAttribute("aria-hidden", "true");
    this.content.append(this.anchor);
    this.transcript.append(this.content);

    this.jumpButton = document.createElement("button");
    this.jumpButton.type = "button";
    this.jumpButton.className = "vibbi-chat-jump";
    this.jumpButton.textContent = "Jump to latest";
    this.jumpButton.hidden = true;

    transcriptWrap.append(this.transcript, this.jumpButton);

    // Delegated copy-code handler for the Shiki code blocks rendered into the
    // transcript; one listener covers every bubble, now and after re-render.
    installCodeCopy(this.transcript);
    // Under the Tauri CSP an external link must not navigate the app webview:
    // one delegated listener routes external-link clicks to the system browser.
    installExternalLinkOpener(this.transcript);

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
    this.setModelOptions(DEFAULT_MODEL);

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
    this.root.append(transcriptWrap, composerWrap);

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

    // Stick-to-bottom tracking (scroll/jump listeners + content-growth follow).
    this.follow = new FollowController(this.transcript, this.content, this.jumpButton);

    this.applyStreamingUi();
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    // The panel id keys this conversation; fall back to the default only if the
    // dock somehow handed us an empty id.
    this.conversationId = params.api.id || DEFAULT_CONVERSATION_ID;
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
    // Tear down the scroll machinery first so a queued follow cannot touch the
    // detached DOM.
    this.follow.dispose();
    // Stop any in-flight stream so the backend reaps its task and connection.
    if (this.state.streaming) {
      void cancelChat(this.conversationId);
    }
    if (this.unlisten) {
      this.unlisten();
      this.unlisten = null;
    }
    // Dispose every live smd parser so a pending fence-close upgrade cannot
    // mutate a detached bubble after teardown.
    for (const stream of this.streams.values()) {
      stream.controller.dispose();
    }
    this.streams.clear();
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
    this.follow.schedule();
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
        // Keep the anchor sentinel last so it stays the scroll-anchor target.
        this.content.insertBefore(bubble, this.anchor);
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

  // Updates one bubble to reflect its message. User turns are static text; an
  // assistant turn streams live through smd (fed the new content suffix each
  // delta) and finalizes once, on the streaming->complete transition.
  private updateBubble(bubble: HTMLElement, message: Message): void {
    const body = bubble.firstElementChild as HTMLElement;
    const last = this.renderedStatus.get(message.id);

    if (message.role === "user") {
      body.textContent = message.content;
      this.renderedStatus.set(message.id, message.status);
      return;
    }

    if (message.status === "error") {
      // Handle the failure once. Abandon the live parser: the partial text smd
      // already built stays in the bubble, with the error line appended beneath.
      if (last !== "error") {
        this.disposeStream(message.id);
        bubble.classList.add("vibbi-chat-msg-error");
        const notice = document.createElement("div");
        notice.className = "vibbi-chat-error";
        notice.textContent = message.error ?? "The agent request failed.";
        body.append(notice);
        this.renderedStatus.set(message.id, message.status);
      }
      return;
    }

    if (message.status === "streaming") {
      this.streamInto(body, message);
      this.renderedStatus.set(message.id, message.status);
      return;
    }

    // Complete: finalize once (on transition or first paint). Mark it up front
    // so intervening reconciles do not re-enter the async finalize.
    if (last !== "complete") {
      this.renderedStatus.set(message.id, message.status);
      void this.finalizeTurn(message.id, body, message.content);
    }
  }

  // Feeds the new suffix of a streaming turn to its smd parser, creating the
  // parser on the first non-empty chunk. Content is append-only, so the slice
  // past what has already been fed is exactly the delta smd needs.
  private streamInto(body: HTMLElement, message: Message): void {
    if (message.content === "") {
      if (!this.streams.has(message.id)) {
        body.textContent = "...";
      }
      return;
    }
    let stream = this.streams.get(message.id);
    if (!stream) {
      // First real content: clear the "..." placeholder before smd appends.
      body.textContent = "";
      stream = { controller: createStreamController(body), fed: 0 };
      this.streams.set(message.id, stream);
    }
    const chunk = message.content.slice(stream.fed);
    if (chunk !== "") {
      stream.controller.write(chunk);
      stream.fed = message.content.length;
    }
  }

  // Finalizes a completed assistant turn. A turn streamed live through smd is
  // flushed, then its finished DOM is run past the DOMPurify detector; if
  // anything was stripped the live DOM is discarded for the trusted atomic
  // render. A turn that never streamed live (instant completion) uses the atomic
  // render directly.
  private async finalizeTurn(id: string, body: HTMLElement, content: string): Promise<void> {
    const stream = this.streams.get(id);
    if (stream) {
      const chunk = content.slice(stream.fed);
      if (chunk !== "") {
        stream.controller.write(chunk);
        stream.fed = content.length;
      }
      await stream.controller.end();
      this.streams.delete(id);
      if (this.disposed) {
        return;
      }
      if (!detectSanitizerBreach(body.innerHTML)) {
        return;
      }
      // A construct escaped smd's append-only guards: discard and re-render from
      // the trusted path rather than trust the live DOM.
      body.replaceChildren();
    }
    const html = await renderMarkdownHighlighted(content);
    if (this.disposed) {
      return;
    }
    const target = this.bubbles.get(id)?.firstElementChild as HTMLElement | undefined;
    if (target) {
      target.innerHTML = html;
    }
  }

  // Tears down a turn's live parser, if any, so no pending upgrade fires.
  private disposeStream(id: string): void {
    const stream = this.streams.get(id);
    if (stream) {
      stream.controller.dispose();
      this.streams.delete(id);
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
    this.modelSelect.replaceChildren(
      ...modelOptionsFor(selected).map((model) => {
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

  private nextId(): string {
    this.idCounter += 1;
    return `m${this.idCounter}`;
  }
}

// Factory for the Dockview "chat" component.
export function createChatPanel(): IContentRenderer {
  return new ChatPanel();
}
