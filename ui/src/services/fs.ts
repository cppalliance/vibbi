// The filesystem service: the frontend's boundary to the Rust workspace
// commands. Every path here is an opaque absolute-path handle minted by the
// backend (from `list_roots` / `list_dir`); the frontend never constructs or
// validates paths itself - the backend canonicalizes and confirms each one is
// inside a permitted root before touching disk. This module also owns the
// reactive set of workspace roots (a single module-scoped signal, the same lean
// pattern as the workbench chrome state) so the Explorer and the add-folder
// command share one source of truth.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { createSignal } from "solid-js";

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

// The shape Rust serializes a directory entry as (snake/camel differs by the
// serde attribute; the Rust struct uses `is_dir`). Normalized on the way in.
interface RawDirEntry {
  readonly name: string;
  readonly is_dir: boolean;
  readonly path: string;
}

// A filesystem change reported by a root's watcher, mirroring the Rust
// `ChangeEvent` (kind is serialized lowercase).
export interface FsChangeEvent {
  readonly kind: "created" | "modified" | "removed";
  readonly path: string;
}

// The Tauri event name the backend emits watcher changes on.
const FS_CHANGE_EVENT = "workspace://fs-change";

// The reactive set of open roots. Read with `roots()`, refreshed from the
// backend by `refreshRoots` and `addFolder`.
const [roots, setRoots] = createSignal<readonly WorkspaceRoot[]>([]);
export { roots };

// Reloads the workspace roots from the backend into the reactive signal. Safe
// to call outside Tauri (a browser preview): failures fall back to no roots.
export async function refreshRoots(): Promise<void> {
  try {
    const next = await invoke<WorkspaceRoot[]>("list_roots");
    setRoots(next);
  } catch (err) {
    console.warn("list_roots failed", err);
  }
}

// Opens the native folder picker and adds the chosen folder as a root, then
// updates the reactive roots. A cancelled picker leaves the set unchanged.
export async function addFolder(): Promise<void> {
  try {
    const next = await invoke<WorkspaceRoot[]>("add_folder");
    setRoots(next);
  } catch (err) {
    console.warn("add_folder failed", err);
  }
}

// Lists the immediate entries of `path`. The backend validates the path against
// the roots and rejects anything that escapes them.
export async function listDir(path: string): Promise<DirEntry[]> {
  const raw = await invoke<RawDirEntry[]>("list_dir", { path });
  return raw.map((entry) => ({
    name: entry.name,
    isDir: entry.is_dir,
    path: entry.path,
  }));
}

// Reads the file at `path` to a string, validated against the roots.
export async function readFile(path: string): Promise<string> {
  return invoke<string>("read_file", { path });
}

// Writes `contents` to `path`, validated against the roots.
export async function writeFile(path: string, contents: string): Promise<void> {
  await invoke("write_file", { path, contents });
}

// Subscribes to backend watcher change events, calling `onChange` for each.
// Returns a promise of the unlisten function; a no-op unlisten outside Tauri.
export async function onFsChange(
  onChange: (event: FsChangeEvent) => void,
): Promise<UnlistenFn> {
  try {
    return await listen<FsChangeEvent>(FS_CHANGE_EVENT, (event) => {
      onChange(event.payload);
    });
  } catch (err) {
    console.warn("failed to subscribe to fs changes", err);
    return () => {};
  }
}
