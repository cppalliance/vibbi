// The chat service: the frontend's typed boundary to the Rust chat commands and
// the streaming delta event. Like the terminal and browser services, every call
// degrades gracefully outside Tauri (a plain preview or a unit test) instead of
// throwing - except `sendChat`, whose backend rejection (e.g. a missing API
// key) is a real error the panel must surface, so it is reported, not swallowed.
import { type UnlistenFn } from "@tauri-apps/api/event";

import { commands, events, type ChatConfig, type ChatDelta, type ChatMessage } from "../bindings";
import { getDockApi } from "./dock";

// The single conversation this slice supports. A later milestone can key panels
// by distinct conversation ids; the wiring already filters events by this.
export const DEFAULT_CONVERSATION_ID = "default";

// Turns an unknown thrown/rejected value into a display string, never leaking an
// object shape or `[object Object]` into the transcript.
function errorText(err: unknown): string {
  if (typeof err === "string") {
    return err;
  }
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

// Maps a raw backend error to a clear, actionable line. A missing/blank API key
// is the expected first-run failure, so it gets a concrete instruction; other
// failures pass through as reported.
export function friendlyChatError(raw: string): string {
  if (/api[\s_-]*key|ANTHROPIC_API_KEY|missingapikey/i.test(raw)) {
    return "Set ANTHROPIC_API_KEY in the environment, then try again.";
  }
  return raw.trim() === "" ? "The chat request failed." : raw;
}

// Starts streaming a completion for `conversationId` from the given transcript.
// Resolves to null on success, or a friendly error string when the command is
// rejected (missing key, unreadable model) or the backend is unavailable - the
// caller records that as an inline error without crashing.
export async function sendChat(
  conversationId: string,
  messages: ChatMessage[],
): Promise<string | null> {
  try {
    await commands.chatSend(conversationId, messages, null);
    return null;
  } catch (err) {
    return friendlyChatError(errorText(err));
  }
}

// Cancels the in-flight stream for `conversationId`. Idempotent backend-side; a
// no-op outside Tauri.
export async function cancelChat(conversationId: string): Promise<void> {
  try {
    await commands.chatCancel(conversationId);
  } catch (err) {
    console.warn("chat_cancel failed", err);
  }
}

// Reads the persisted chat config (the selected model), or null when the backend
// is unavailable so the panel can fall back without throwing.
export async function getChatConfig(): Promise<ChatConfig | null> {
  try {
    return await commands.chatGetConfig();
  } catch (err) {
    console.warn("chat_get_config failed", err);
    return null;
  }
}

// Persists `model` as the selected chat model. A no-op outside Tauri.
export async function setChatModel(model: string): Promise<void> {
  try {
    await commands.chatSetModel(model);
  } catch (err) {
    console.warn("chat_set_model failed", err);
  }
}

// Subscribes to streaming deltas for `conversationId`, invoking `onDelta` with
// each decoded stream event. Filters by conversation so a future second panel
// does not cross wires. Returns a promise of the unlisten function; a no-op
// unlisten outside Tauri.
export async function subscribeChatDelta(
  conversationId: string,
  onDelta: (delta: ChatDelta["delta"]) => void,
): Promise<UnlistenFn> {
  try {
    return await events.chatDelta.listen((event) => {
      if (event.payload.conversationId === conversationId) {
        onDelta(event.payload.delta);
      }
    });
  } catch (err) {
    console.warn("failed to subscribe to chat deltas", err);
    return () => {};
  }
}

// Opens the chat panel docked on the right (a secondary side bar), or reveals it
// if already open. Returns its panel id, or null when the dock is not mounted.
export function openChatPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  const existing = api.getPanel("chat");
  if (existing) {
    existing.api.setActive();
    return "chat";
  }
  const panel = api.addPanel({
    id: "chat",
    component: "chat",
    title: "Chat",
    position: { direction: "right" },
  });
  panel.api.setActive();
  return "chat";
}
