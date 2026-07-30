// The chat service: the frontend's typed boundary to the Rust chat commands and
// the streaming delta event. Like the terminal and browser services, every call
// degrades gracefully outside Tauri (a plain preview or a unit test) instead of
// throwing - except `sendChat`, whose backend rejection (e.g. a missing API
// key) is a real error the panel must surface, so it is reported, not swallowed.
import { type UnlistenFn } from "@tauri-apps/api/event";
import type { DockviewApi } from "dockview-core";

import { commands, events, type ChatConfig, type ChatDelta, type ChatMessage } from "../bindings";
import { getDockApi } from "./dock";
import { CHAT_PANEL_PREFIX, isChatPanelId } from "./panelKind";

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
  return raw.trim() === "" ? "The agent request failed." : raw;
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

// The Dockview component every chat tab renders with. The component name is
// shared; only the panel IDS differ (`chat-<n>`), so one registered renderer
// backs every conversation tab.
const CHAT_COMPONENT = "chat";

// The next unused chat panel id given every existing panel id. Pure so a chat
// restored from the persisted layout is counted and never reissued: the new id
// is `chat-<max(existing chat-<k>) + 1>`, starting at `chat-1`. The legacy
// singleton id `"chat"` (from before multi-tab) counts as number 0, so the
// first new tab after a restore becomes `chat-1`. Non-chat ids are ignored.
export function nextChatId(existingIds: string[]): string {
  let max = 0;
  for (const id of existingIds) {
    if (id === "chat") {
      continue;
    }
    if (!id.startsWith(CHAT_PANEL_PREFIX)) {
      continue;
    }
    const n = Number(id.slice(CHAT_PANEL_PREFIX.length));
    if (Number.isInteger(n) && n > max) {
      max = n;
    }
  }
  return `${CHAT_PANEL_PREFIX}${max + 1}`;
}

// The ids of the panels that are chat tabs, in dock order.
function chatPanelIds(api: DockviewApi): string[] {
  return api.panels.map((panel) => panel.id).filter(isChatPanelId);
}

// Locks every group that holds a chat tab so no panel can be dropped into it
// (dockview-core 7.0.4: `group.locked = true` disables the center/tab drop
// zones). This keeps a dragged editor tab from ever landing among the agent
// conversations and mixing code with chat. Programmatic tab adds (newChatPanel,
// the header "+") and the side bar toggle are unaffected by the lock, since
// `addPanel` never consults `locked`. Called after each chat tab is created and
// on the restore reconcile in Dock.tsx. No-op outside a mounted dock.
export function lockChatGroups(api: DockviewApi): void {
  for (const group of api.groups) {
    if (group.panels.some((panel) => isChatPanelId(panel.id))) {
      group.locked = true;
    }
  }
}

// Opens the chat group docked on the right, or reveals it if already open.
// Reveal focuses the most-recently-active chat tab (the dock's active panel when
// it is a chat, else the first chat tab). The first-ever open creates the group
// with `chat-1` docked right at 360px. Returns the focused/created panel id, or
// null when the dock is not mounted.
export function openChatPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  const chatIds = chatPanelIds(api);
  if (chatIds.length > 0) {
    const active = api.activePanel;
    const targetId =
      active && chatIds.includes(active.id) ? active.id : (chatIds[0] as string);
    api.getPanel(targetId)?.api.setActive();
    return targetId;
  }
  const id = nextChatId([]);
  const panel = api.addPanel({
    id,
    component: CHAT_COMPONENT,
    title: "Agent",
    initialWidth: 360,
    position: { direction: "right" },
  });
  lockChatGroups(api);
  panel.api.setActive();
  return id;
}

// Always adds a NEW chat conversation as a tab in the chat group and activates
// it. When no chat group exists yet it behaves like the create path in
// `openChatPanel` (docks the first chat right at 360px). The id is allocated
// from the max existing `chat-<n>` so a restored tab is never collided with.
// Returns the new panel id, or null when the dock is not mounted.
export function newChatPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  const chatIds = chatPanelIds(api);
  const id = nextChatId(api.panels.map((panel) => panel.id));
  const referenceId = chatIds[0];
  const panel = api.addPanel({
    id,
    component: CHAT_COMPONENT,
    title: "Agent",
    ...(referenceId !== undefined
      ? { position: { referencePanel: referenceId, direction: "within" } }
      : { initialWidth: 360, position: { direction: "right" } }),
  });
  lockChatGroups(api);
  panel.api.setActive();
  return id;
}
