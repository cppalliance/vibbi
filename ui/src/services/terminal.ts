// The terminal service: the frontend's boundary to the Rust PTY commands. Each
// terminal panel owns one PTY session hosted by the backend; this module is the
// thin, typed bridge that creates and closes sessions, forwards keystrokes and
// resize requests, and subscribes to the backend's output events.
//
// Every call is wrapped so that running outside Tauri (a plain browser preview
// or a unit test) degrades to a console warning rather than throwing - the same
// pattern the filesystem and browser services use.
import { type UnlistenFn } from "@tauri-apps/api/event";
import type { DockviewApi } from "dockview-core";

import { commands, events, type TerminalProfile } from "../bindings";
import { getDockApi } from "./dock";
import {
  LEGACY_TERMINAL_PANEL_ID,
  TERMINAL_PANEL_PREFIX,
  isEditorPanelId,
  isTerminalPanelId,
} from "./panelKind";

// Creates a PTY session sized `cols` by `rows`, returning its id, or null when
// the backend is unavailable (a non-Tauri preview) or the shell fails to spawn.
// `profileId` selects the shell profile to launch; omit it (or pass an unknown
// id) to launch the platform default shell.
export async function createTerminal(
  cols: number,
  rows: number,
  profileId?: string,
): Promise<number | null> {
  try {
    return await commands.terminalCreate(cols, rows, profileId ?? null);
  } catch (err) {
    console.warn("terminal_create failed", err);
    return null;
  }
}

// The Dockview panel-param key carrying the chosen profile id from the "+"
// dropdown into a terminal panel's renderer, where it is passed to
// `createTerminal`. Kept here so the writer (this service) and the reader (the
// panel renderer) share one source of truth.
export const TERMINAL_PROFILE_PARAM = "profileId";

// The available shell profiles, loaded once and cached. A failed load (a
// non-Tauri preview, or a transient backend error) resolves to an empty list and
// clears the cache so a later call can retry. Concurrent callers share the one
// in-flight request.
let profilesPromise: Promise<TerminalProfile[]> | null = null;

// Loads the shell profiles the terminal can launch (PowerShell, cmd, Git Bash,
// WSL on Windows; the default shell elsewhere), for the profile picker.
export async function loadTerminalProfiles(): Promise<TerminalProfile[]> {
  if (!profilesPromise) {
    profilesPromise = commands.terminalListProfiles().catch((err: unknown) => {
      console.warn("terminal_list_profiles failed", err);
      // Drop the cache so a later open retries rather than sticking on empty.
      profilesPromise = null;
      return [] as TerminalProfile[];
    });
  }
  return profilesPromise;
}

// Writes `data` (keystrokes or control sequences) to terminal `id`.
export async function writeTerminal(id: number, data: string): Promise<void> {
  try {
    await commands.terminalWrite(id, data);
  } catch (err) {
    console.warn("terminal_write failed", err);
  }
}

// Resizes terminal `id` to `cols` by `rows`.
export async function resizeTerminal(id: number, cols: number, rows: number): Promise<void> {
  try {
    await commands.terminalResize(id, cols, rows);
  } catch (err) {
    console.warn("terminal_resize failed", err);
  }
}

// Closes terminal `id`, terminating its shell. A no-op backend-side for an
// unknown or already-closed id.
export async function closeTerminal(id: number): Promise<void> {
  try {
    await commands.terminalClose(id);
  } catch (err) {
    console.warn("terminal_close failed", err);
  }
}

// The Dockview component every terminal tab renders with. The component name is
// shared; only the panel IDS differ (`terminal-<n>`), so one registered
// renderer backs every terminal tab, and each panel creates and owns its own
// backend PTY session keyed by the id `terminalCreate` mints.
const TERMINAL_COMPONENT = "terminal";

// The next unused terminal panel id given every existing panel id. Pure so a
// terminal restored from the persisted layout is counted and never reissued:
// the new id is `terminal-<max(existing terminal-<k>) + 1>`, starting at
// `terminal-1`. The legacy singleton id `"terminal"` (the default layout still
// seeds it) counts as number 0, so the first new tab after a restore becomes
// `terminal-1`. Non-terminal ids are ignored. Mirrors `nextChatId`.
export function nextTerminalId(existingIds: string[]): string {
  let max = 0;
  for (const id of existingIds) {
    if (id === LEGACY_TERMINAL_PANEL_ID) {
      continue;
    }
    if (!id.startsWith(TERMINAL_PANEL_PREFIX)) {
      continue;
    }
    const n = Number(id.slice(TERMINAL_PANEL_PREFIX.length));
    if (Number.isInteger(n) && n > max) {
      max = n;
    }
  }
  return `${TERMINAL_PANEL_PREFIX}${max + 1}`;
}

// The ids of the panels that are terminal tabs, in dock order.
function terminalPanelIds(api: DockviewApi): string[] {
  return api.panels.map((panel) => panel.id).filter(isTerminalPanelId);
}

// Locks every group that holds a terminal tab so no editor tab can be dropped
// into it (dockview-core 7.0.4: `group.locked = true` disables the center/tab
// drop zones), matching VS Code where editors never land in the terminal panel.
// Programmatic tab adds (newTerminalPanel, the header "+") are unaffected, since
// `addPanel` never consults `locked`. Mirrors `lockChatGroups`; called after
// each terminal tab is created and on the restore reconcile in Dock.tsx. No-op
// outside a mounted dock.
export function lockTerminalGroups(api: DockviewApi): void {
  for (const group of api.groups) {
    if (group.panels.some((panel) => isTerminalPanelId(panel.id))) {
      group.locked = true;
    }
  }
}

// Adds a new terminal tab and activates it. When a terminal group already
// exists the tab docks `within` it (beside the other terminals); otherwise the
// first terminal is created in the bottom-panel slot below an editor when one
// exists, else at dockview's default position. Each terminal panel's content
// renderer creates its OWN backend PTY, so every tab is a distinct session. The
// id is allocated from the max existing `terminal-<n>` so a restored tab is
// never collided with. Returns the new panel id.
function addTerminalTab(api: DockviewApi, profileId?: string): string {
  const id = nextTerminalId(api.panels.map((panel) => panel.id));
  const referenceId = terminalPanelIds(api)[0];
  const editorId = api.panels.find((panel) => isEditorPanelId(panel.id))?.id;
  const position =
    referenceId !== undefined
      ? { referencePanel: referenceId, direction: "within" as const }
      : editorId !== undefined
        ? { referencePanel: editorId, direction: "below" as const }
        : undefined;
  const panel = api.addPanel({
    id,
    component: TERMINAL_COMPONENT,
    title: "Terminal",
    ...(profileId !== undefined ? { params: { [TERMINAL_PROFILE_PARAM]: profileId } } : {}),
    ...(position ? { position } : {}),
  });
  lockTerminalGroups(api);
  panel.api.setActive();
  return id;
}

// Reveals the terminal group, or creates it on the first-ever open. Reveal
// focuses the most-recently-active terminal tab (the dock's active panel when it
// is a terminal, else the first terminal tab). Returns the focused/created panel
// id, or null when the dock is not mounted. Mirrors `openChatPanel`.
export function openTerminalPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  const ids = terminalPanelIds(api);
  if (ids.length > 0) {
    const active = api.activePanel;
    const targetId =
      active && ids.includes(active.id) ? active.id : (ids[0] as string);
    api.getPanel(targetId)?.api.setActive();
    return targetId;
  }
  return addTerminalTab(api);
}

// Always adds a NEW terminal as a tab in the terminal group and activates it.
// When no terminal group exists yet it creates the first one (like the create
// path in `openTerminalPanel`). `profileId` picks the shell profile to launch;
// omit it to launch the default profile. Returns the new panel id, or null when
// the dock is not mounted. Mirrors `newChatPanel`.
export function newTerminalPanel(profileId?: string): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  return addTerminalTab(api, profileId);
}

// Opens a new terminal as a split beside the active terminal: a new group to the
// right of the current terminal's group, each holding its own live PTY, matching
// VS Code's `Ctrl+Shift+5`. Falls back to a plain new tab when no terminal is
// open to split against. Returns the new panel id, or null when the dock is not
// mounted.
export function splitTerminalPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  const ids = terminalPanelIds(api);
  const active = api.activePanel;
  const referenceId =
    active && ids.includes(active.id) ? active.id : ids[0];
  if (referenceId === undefined) {
    return addTerminalTab(api);
  }
  const id = nextTerminalId(api.panels.map((panel) => panel.id));
  const panel = api.addPanel({
    id,
    component: TERMINAL_COMPONENT,
    title: "Terminal",
    position: { referencePanel: referenceId, direction: "right" },
  });
  lockTerminalGroups(api);
  panel.api.setActive();
  return id;
}

// Subscribes to output for every terminal, invoking `onChunk` with the emitting
// terminal's id and its bytes. Callers filter by id (an id is minted per panel
// only after `createTerminal` resolves, so a panel subscribes first and routes
// on the id). Returns a promise of the unlisten function; a no-op outside Tauri.
export async function subscribeTerminalData(
  onChunk: (id: number, data: Uint8Array) => void,
): Promise<UnlistenFn> {
  try {
    return await events.terminalData.listen((event) => {
      onChunk(event.payload.id, new Uint8Array(event.payload.data));
    });
  } catch (err) {
    console.warn("failed to subscribe to terminal data", err);
    return () => {};
  }
}
