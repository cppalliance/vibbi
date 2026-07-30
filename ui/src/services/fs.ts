// The filesystem service: the frontend's boundary to the Rust workspace
// commands. Every path here is an opaque absolute-path handle minted by the
// backend (from `list_roots` / `list_dir`); the frontend never constructs or
// validates paths itself - the backend canonicalizes and confirms each one is
// inside a permitted root before touching disk. This module also owns the
// reactive set of workspace roots (a single module-scoped signal, the same lean
// pattern as the workbench chrome state) so the Explorer and the add-folder
// command share one source of truth.
import { type UnlistenFn } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";

import { commands, events } from "../bindings";

// A permitted workspace root, mirroring the Rust `WorkspaceRoot`.
export interface WorkspaceRoot {
  readonly name: string;
  readonly path: string;
}

// One entry in a directory listing, mirroring the Rust `DirEntry`.
export interface DirEntry {
  readonly name: string;
  readonly isDir: boolean;
  readonly path: string;
}

// A filesystem change reported by a root's watcher, mirroring the Rust
// `ChangeEvent` (kind is serialized lowercase).
export interface FsChangeEvent {
  readonly kind: "created" | "modified" | "removed";
  readonly path: string;
}

// The reactive set of open roots. Read with `roots()`, refreshed from the
// backend by `refreshRoots` and `addFolder`.
const [roots, setRoots] = createSignal<readonly WorkspaceRoot[]>([]);
export { roots };

// Reloads the workspace roots from the backend into the reactive signal. Safe
// to call outside Tauri (a browser preview): failures fall back to no roots.
export async function refreshRoots(): Promise<void> {
  try {
    const next = await commands.listRoots();
    setRoots(next);
  } catch (err) {
    console.warn("list_roots failed", err);
  }
}

// Opens the native folder picker and adds the chosen folder as a root, then
// updates the reactive roots. A cancelled picker leaves the set unchanged.
export async function addFolder(): Promise<void> {
  try {
    const next = await commands.addFolder();
    setRoots(next);
  } catch (err) {
    console.warn("add_folder failed", err);
  }
}

// Lists the immediate entries of `path`. The backend validates the path against
// the roots and rejects anything that escapes them.
export async function listDir(path: string): Promise<DirEntry[]> {
  const raw = await commands.listDir(path);
  return raw.map((entry) => ({
    name: entry.name,
    isDir: entry.is_dir,
    path: entry.path,
  }));
}

// Reads the file at `path` to a string, validated against the roots.
export async function readFile(path: string): Promise<string> {
  return commands.readFile(path);
}

// Lists every file across the workspace roots (hidden and gitignored files
// skipped, bounded by a backend cap), as absolute path strings. Backs the
// Ctrl+P quick-open switcher. Returns an empty list outside Tauri or when no
// root is open, so callers can render an empty picker rather than error.
export async function listFiles(): Promise<string[]> {
  try {
    return await commands.listFiles();
  } catch (err) {
    console.warn("list_files failed", err);
    return [];
  }
}

// Writes `contents` to `path`, validated against the roots.
export async function writeFile(path: string, contents: string): Promise<void> {
  await commands.writeFile(path, contents);
}

// Creates an empty file at `path` (validated against the roots). Rejects if the
// file already exists, so it never clobbers. Errors propagate to the caller to
// surface as a notification.
export async function createFile(path: string): Promise<void> {
  await commands.createFile(path);
}

// Creates a directory at `path` (validated against the roots). Rejects if it
// already exists. Errors propagate to the caller.
export async function createDir(path: string): Promise<void> {
  await commands.createDir(path);
}

// Renames `from` to `to` (both validated against the roots). Rejects if `to`
// already exists, so it never overwrites. Errors propagate to the caller.
export async function renamePath(from: string, to: string): Promise<void> {
  await commands.renamePath(from, to);
}

// Moves `path` to the OS trash / recycle bin (validated against the roots), so
// the delete is recoverable. Errors propagate to the caller.
export async function deleteToTrash(path: string): Promise<void> {
  await commands.deleteToTrash(path);
}

// Subscribes to backend watcher change events, calling `onChange` for each.
// Returns a promise of the unlisten function; a no-op unlisten outside Tauri.
export async function onFsChange(
  onChange: (event: FsChangeEvent) => void,
): Promise<UnlistenFn> {
  try {
    return await events.workspaceFsChange.listen((event) => {
      onChange(event.payload);
    });
  } catch (err) {
    console.warn("failed to subscribe to fs changes", err);
    return () => {};
  }
}
