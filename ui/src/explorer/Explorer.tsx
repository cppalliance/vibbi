// The Explorer view: the workspace tree in the primary side bar. It shows every
// workspace root and lazily lists a directory's children the first time it is
// expanded, so the tree never walks the whole filesystem up front. Clicking a
// file opens it in an editor tab with its real content. A debounced watcher
// subscription re-lists the currently expanded directories when the backend
// reports changes, so the tree tracks disk without a manual refresh.
//
// The tree state (which directories are expanded, and the cached children per
// path) lives in two module-local signals here rather than a store: the surface
// is small and the Explorer is the only reader, keeping the reactive footprint
// lean. The set of roots is shared reactive state from the fs service.
import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import type { UnlistenFn } from "@tauri-apps/api/event";

import { openFile } from "../services/editor";
import {
  addFolder,
  listDir,
  onFsChange,
  refreshRoots,
  roots,
  type DirEntry,
} from "../services/fs";
import { iconForEntry } from "./icons";
import { iconSvg } from "./iconSvgs";

// Directory paths currently expanded in the tree.
const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
// Cached children per directory path, populated on first expand and refreshed
// on watcher events.
const [children, setChildren] = createSignal<Readonly<Record<string, DirEntry[]>>>({});

// Loads (or reloads) the children of `path` into the cache.
async function loadChildren(path: string): Promise<void> {
  try {
    const entries = await listDir(path);
    setChildren((prev) => ({ ...prev, [path]: entries }));
  } catch (err) {
    console.warn("list_dir failed", path, err);
  }
}

// Toggles a directory's expanded state, lazily loading its children the first
// time it opens.
async function toggleDir(path: string): Promise<void> {
  const isOpen = expanded().has(path);
  const next = new Set(expanded());
  if (isOpen) {
    next.delete(path);
  } else {
    next.add(path);
    if (!(path in children())) {
      await loadChildren(path);
    }
  }
  setExpanded(next);
}

// Re-lists every currently expanded directory. Called (debounced) on watcher
// events so the tree reflects creates, deletes, and renames.
async function reloadExpanded(): Promise<void> {
  await Promise.all([...expanded()].map((path) => loadChildren(path)));
}

// One tree row: a directory (with an expand chevron) or a file (which opens on
// click). Rendered recursively for expanded directories.
function TreeNode(props: { entry: DirEntry; depth: number }) {
  const isExpanded = () => expanded().has(props.entry.path);
  const kids = () => children()[props.entry.path] ?? [];
  const indent = () => `${props.depth * 12 + 8}px`;

  const onClick = () => {
    if (props.entry.isDir) {
      void toggleDir(props.entry.path);
    } else {
      void openFile(props.entry.path);
    }
  };

  // The material-icon-theme glyph for this entry (folder icons track the
  // open/closed state), rendered as inline SVG so it keeps its material colors.
  const fileIconMarkup = () => {
    const { name, isDir } = props.entry;
    const open = isDir && isExpanded();
    const iconId = iconForEntry(name, isDir, open);
    return iconSvg(iconId, isDir ? (open ? "folder-open" : "folder") : "file");
  };

  return (
    <>
      <button
        type="button"
        class="vibbi-tree-row"
        style={{ "padding-left": indent() }}
        title={props.entry.path}
        onClick={onClick}
      >
        <span class="vibbi-tree-twisty">
          <Show when={props.entry.isDir}>
            <i
              class={`codicon codicon-chevron-${isExpanded() ? "down" : "right"}`}
              aria-hidden="true"
            />
          </Show>
        </span>
        {/* eslint-disable-next-line solid/no-innerhtml */}
        <span class="vibbi-tree-icon" innerHTML={fileIconMarkup()} />
        <span class="vibbi-tree-label">{props.entry.name}</span>
      </button>
      <Show when={props.entry.isDir && isExpanded()}>
        <For each={kids()}>
          {(child) => <TreeNode entry={child} depth={props.depth + 1} />}
        </For>
      </Show>
    </>
  );
}

export default function Explorer() {
  onMount(() => {
    void refreshRoots();

    // Coalesce a burst of watcher events into a single reload of the expanded
    // directories, matching the debounce the layout persistence already uses.
    let timer: number | undefined;
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    void onFsChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void reloadExpanded(), 250);
    }).then((fn) => {
      // If the component unmounted before the listen promise resolved, the
      // cleanup already ran; unsubscribe immediately instead of leaking.
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    onCleanup(() => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten?.();
    });
  });

  return (
    <div class="vibbi-explorer">
      <Show
        when={roots().length > 0}
        fallback={
          <div class="vibbi-explorer-empty">
            <p>No folder open.</p>
            <button
              type="button"
              class="vibbi-explorer-add"
              onClick={() => void addFolder()}
            >
              Add Folder to Workspace
            </button>
          </div>
        }
      >
        <For each={roots()}>
          {(root) => (
            <TreeNode
              entry={{ name: root.name, isDir: true, path: root.path }}
              depth={0}
            />
          )}
        </For>
      </Show>
    </div>
  );
}
