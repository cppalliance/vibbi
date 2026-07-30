// The Explorer view: the workspace tree in the primary side bar. It shows every
// workspace root and lazily lists a directory's children the first time it is
// expanded, so the tree never walks the whole filesystem up front. Clicking a
// file opens it in an editor tab with its real content. A debounced watcher
// subscription re-lists the currently expanded directories when the backend
// reports changes, so the tree tracks disk without a manual refresh.
//
// The visible (expanded) tree is flattened into one linear row list and drawn
// through a virtualizer, so a directory with thousands of entries only mounts
// the rows on screen (plus a small overscan) while a spacer preserves the full
// scroll height. The scroll container is the side-bar body that already wraps
// this view, so the tree keeps its existing overflow and styling.
//
// The tree state (which directories are expanded, and the cached children per
// path) lives in two module-local signals here rather than a store: the surface
// is small and the Explorer is the only reader, keeping the reactive footprint
// lean. The set of roots is shared reactive state from the fs service.
import { For, Show, createMemo, createSignal, onCleanup, onMount } from "solid-js";
import type { JSX } from "solid-js";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { createVirtualizer } from "@tanstack/solid-virtual";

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
import { flattenVisibleTree, type TreeRow } from "./tree";

// Directory paths currently expanded in the tree.
const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
// Cached children per directory path, populated on first expand and refreshed
// on watcher events.
const [children, setChildren] = createSignal<Readonly<Record<string, DirEntry[]>>>({});

// Estimated row height in CSS pixels, refined to the real height by the
// virtualizer's per-row measurement so the estimate never affects layout: rows
// are single-line (label ellipsizes) and uniform, so one measurement is exact.
const ROW_ESTIMATE = 22;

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
// click). Positioned absolutely at its virtual offset and measured in place.
function TreeNodeRow(props: {
  row: TreeRow;
  index: number;
  start: number;
  measure: (el: Element | null) => void;
}) {
  const entry = () => props.row.entry;
  const isExpanded = () => expanded().has(entry().path);
  const indent = () => `${props.row.depth * 12 + 8}px`;

  const onClick = () => {
    if (entry().isDir) {
      void toggleDir(entry().path);
    } else {
      void openFile(entry().path);
    }
  };

  // The material-icon-theme glyph for this entry (folder icons track the
  // open/closed state), rendered as inline SVG so it keeps its material colors.
  const fileIconMarkup = () => {
    const { name, isDir } = entry();
    const open = isDir && isExpanded();
    const iconId = iconForEntry(name, isDir, open);
    return iconSvg(iconId, isDir ? (open ? "folder-open" : "folder") : "file");
  };

  return (
    <button
      type="button"
      class="vibbi-tree-row"
      data-index={props.index}
      ref={props.measure}
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        transform: `translateY(${props.start}px)`,
        "padding-left": indent(),
      }}
      title={entry().path}
      onClick={onClick}
    >
      <span class="vibbi-tree-twisty">
        <Show when={entry().isDir}>
          <i
            class={`codicon codicon-chevron-${isExpanded() ? "down" : "right"}`}
            aria-hidden="true"
          />
        </Show>
      </span>
      {/* eslint-disable-next-line solid/no-innerhtml */}
      <span class="vibbi-tree-icon" innerHTML={fileIconMarkup()} />
      <span class="vibbi-tree-label">{entry().name}</span>
    </button>
  );
}

export default function Explorer(): JSX.Element {
  // The virtualizer scrolls inside the side-bar body that already wraps this
  // view. The ref fires before the root is attached to that ancestor, so the
  // scroll element is resolved lazily from the live DOM each time the
  // virtualizer asks: solid-virtual reads it again in its onMount, by which
  // point the closest() lookup succeeds.
  let explorerEl: HTMLElement | undefined;

  const rows = createMemo(() => flattenVisibleTree(roots(), expanded(), children()));

  const virtualizer = createVirtualizer({
    get count() {
      return rows().length;
    },
    getScrollElement: () =>
      explorerEl?.closest<HTMLElement>(".vibbi-sidebar-body") ?? null,
    estimateSize: () => ROW_ESTIMATE,
    getItemKey: (index) => rows()[index]?.entry.path ?? index,
    overscan: 12,
  });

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
    <div
      class="vibbi-explorer"
      ref={(el) => {
        explorerEl = el;
      }}
    >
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
        <div
          style={{ position: "relative", width: "100%", height: `${virtualizer.getTotalSize()}px` }}
        >
          <For each={virtualizer.getVirtualItems()}>
            {(item) => (
              <Show when={rows()[item.index]}>
                {(row) => (
                  <TreeNodeRow
                    row={row()}
                    index={item.index}
                    start={item.start}
                    measure={virtualizer.measureElement}
                  />
                )}
              </Show>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
