// The chat conversation store: a pure, DOM-free reducer over the transcript.
// The panel keeps a single `ConversationState` and advances it only through
// these functions, so the streaming/accumulation logic is unit tested without a
// webview, a backend, or Solid reactivity. Keeping it pure is what lets the
// reactive surface in the panel stay lean (one field, rebuilt imperatively).
//
// A "turn" is one message. Sending appends the user's turn plus an empty
// in-flight assistant turn; stream text deltas accumulate into that in-flight
// turn; a stop finalizes it; an error marks it failed. There is one in-flight
// assistant turn at a time - the last message whose status is `streaming`.
import type { ChatMessage, DeltaEvent, Role } from "../bindings";

// The lifecycle state of one message. A user turn is always `complete`; an
// assistant turn starts `streaming`, then becomes `complete` on stop or `error`
// on failure.
export type MessageStatus = "streaming" | "complete" | "error";

// One rendered turn in the transcript. `content` is the raw text (Markdown for
// assistant turns, rendered+sanitized at display time, never here). `error`
// carries the failure message when `status` is `error`.
export interface Message {
  readonly id: string;
  readonly role: Role;
  readonly content: string;
  readonly status: MessageStatus;
  readonly error?: string;
}

// The whole conversation: its ordered messages and whether an assistant turn is
// currently streaming (drives the Stop button and input disabling).
export interface ConversationState {
  readonly messages: readonly Message[];
  readonly streaming: boolean;
}

// The ids to mint for the two messages a send appends.
export interface TurnIds {
  readonly userId: string;
  readonly assistantId: string;
}

// A fresh, empty conversation.
export const emptyConversation: ConversationState = {
  messages: [],
  streaming: false,
};

// The index of the current in-flight assistant turn (the last `streaming`
// message), or -1 when nothing is streaming.
function streamingIndex(messages: readonly Message[]): number {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.status === "streaming") {
      return i;
    }
  }
  return -1;
}

// Begins a turn: appends the user's message and an empty in-flight assistant
// message, and marks the conversation as streaming. The assistant turn is the
// one that subsequent text deltas accumulate into.
export function startTurn(
  state: ConversationState,
  ids: TurnIds,
  text: string,
): ConversationState {
  const user: Message = {
    id: ids.userId,
    role: "user",
    content: text,
    status: "complete",
  };
  const assistant: Message = {
    id: ids.assistantId,
    role: "assistant",
    content: "",
    status: "streaming",
  };
  return {
    messages: [...state.messages, user, assistant],
    streaming: true,
  };
}

// Accumulates a text fragment onto the in-flight assistant turn. A no-op when
// nothing is streaming, so a stray delta after finalization is ignored rather
// than corrupting a completed message.
export function applyTextDelta(
  state: ConversationState,
  text: string,
): ConversationState {
  const idx = streamingIndex(state.messages);
  if (idx === -1) {
    return state;
  }
  const messages = state.messages.slice();
  const current = messages[idx];
  if (!current) {
    return state;
  }
  messages[idx] = { ...current, content: current.content + text };
  return { ...state, messages };
}

// Finalizes the in-flight assistant turn on a stop, marking it complete and
// clearing the streaming flag. Safe when nothing is streaming.
export function finishStream(state: ConversationState): ConversationState {
  const idx = streamingIndex(state.messages);
  if (idx === -1) {
    return { ...state, streaming: false };
  }
  const messages = state.messages.slice();
  const current = messages[idx];
  if (current) {
    messages[idx] = { ...current, status: "complete" };
  }
  return { messages, streaming: false };
}

// Records a failure. Marks the in-flight assistant turn as `error` with the
// message; if nothing is streaming (e.g. an error arrived with no turn open) it
// appends a standalone error turn so the failure is never lost.
export function recordError(
  state: ConversationState,
  message: string,
): ConversationState {
  const idx = streamingIndex(state.messages);
  if (idx === -1) {
    const failed: Message = {
      id: `error-${state.messages.length}`,
      role: "assistant",
      content: "",
      status: "error",
      error: message,
    };
    return { messages: [...state.messages, failed], streaming: false };
  }
  const messages = state.messages.slice();
  const current = messages[idx];
  if (current) {
    messages[idx] = { ...current, status: "error", error: message };
  }
  return { messages, streaming: false };
}

// Applies one decoded stream event to the conversation. This is the single
// entry point the panel drives from `events.chatDelta`, so the mapping from the
// tagged union to a state transition lives in one tested place.
export function applyDelta(
  state: ConversationState,
  delta: DeltaEvent,
): ConversationState {
  switch (delta.type) {
    case "messageStart":
      return state;
    case "textDelta":
      return applyTextDelta(state, delta.text);
    case "messageStop":
      return finishStream(state);
    case "error":
      return recordError(state, delta.message);
  }
}

// Projects the conversation into the message array the backend expects: only
// finished, non-empty turns, as `{ role, content }`. The in-flight assistant
// turn (empty, streaming) and any failed turn are excluded, so a request never
// carries a placeholder or a turn that never produced text.
export function toRequestMessages(state: ConversationState): ChatMessage[] {
  return state.messages
    .filter((m) => m.status === "complete" && m.content.trim() !== "")
    .map((m): ChatMessage => ({ role: m.role, content: m.content }));
}
