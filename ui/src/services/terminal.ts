// The terminal service: the frontend's boundary to the Rust PTY commands. Each
// terminal panel owns one PTY session hosted by the backend; this module is the
// thin, typed bridge that creates and closes sessions, forwards keystrokes and
// resize requests, and subscribes to the backend's output events.
//
// Every call is wrapped so that running outside Tauri (a plain browser preview
// or a unit test) degrades to a console warning rather than throwing - the same
// pattern the filesystem and browser services use.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import { getDockApi } from "./dock";

// The Tauri event name the backend emits terminal output on. The payload's `id`
// identifies which terminal produced the bytes.
const TERMINAL_DATA_EVENT = "terminal://data";

// One chunk of terminal output, mirroring the Rust `TerminalOutput`. Serde
// encodes the bytes as a number array.
interface TerminalOutput {
  readonly id: number;
  readonly data: number[];
}

// Creates a PTY session sized `cols` by `rows`, returning its id, or null when
// the backend is unavailable (a non-Tauri preview) or the shell fails to spawn.
export async function createTerminal(cols: number, rows: number): Promise<number | null> {
  try {
    return await invoke<number>("terminal_create", { cols, rows });
  } catch (err) {
    console.warn("terminal_create failed", err);
    return null;
  }
}

// Writes `data` (keystrokes or control sequences) to terminal `id`.
export async function writeTerminal(id: number, data: string): Promise<void> {
  try {
    await invoke("terminal_write", { id, data });
  } catch (err) {
    console.warn("terminal_write failed", err);
  }
}

// Resizes terminal `id` to `cols` by `rows`.
export async function resizeTerminal(id: number, cols: number, rows: number): Promise<void> {
  try {
    await invoke("terminal_resize", { id, cols, rows });
  } catch (err) {
    console.warn("terminal_resize failed", err);
  }
}

// Closes terminal `id`, terminating its shell. A no-op backend-side for an
// unknown or already-closed id.
export async function closeTerminal(id: number): Promise<void> {
  try {
    await invoke("terminal_close", { id });
  } catch (err) {
    console.warn("terminal_close failed", err);
  }
}

// Monotonic counter minting unique ids for terminal panels opened after the
// default one (`terminal-<n>`).
let panelCounter = 0;

// Opens a new terminal panel in the dock and activates it, returning its panel
// id, or null when the dock is not mounted. New panels dock as a tab beside the
// default terminal group when it exists. The panel's content renderer
// (registered as the "terminal" component) creates the backend PTY.
export function openTerminalPanel(): string | null {
  const api = getDockApi();
  if (!api) {
    return null;
  }
  panelCounter += 1;
  const id = `terminal-${panelCounter}`;
  const reference = api.getPanel("terminal") ? "terminal" : undefined;
  const panel = api.addPanel({
    id,
    component: "terminal",
    title: "Terminal",
    position: reference ? { referencePanel: reference, direction: "within" } : undefined,
  });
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
    return await listen<TerminalOutput>(TERMINAL_DATA_EVENT, (event) => {
      onChunk(event.payload.id, new Uint8Array(event.payload.data));
    });
  } catch (err) {
    console.warn("failed to subscribe to terminal data", err);
    return () => {};
  }
}
