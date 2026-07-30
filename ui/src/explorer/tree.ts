// Pure visible-tree flattening. The Explorer virtualizes its rows, which needs
// the expanded tree collapsed into one linear list. This module answers "given
// the roots, which directories are expanded, and the cached children, what is
// the ordered list of visible rows and each row's depth?" without touching the
// DOM, so it is unit-testable and drives both rendering and virtualization from
// one source of truth.
import type { DirEntry, WorkspaceRoot } from "../services/fs";

// One flattened, visible tree row: the entry to render and its nesting depth
// (0 for a root), matching the recursive walk the tree used before.
export interface TreeRow {
  readonly entry: DirEntry;
  readonly depth: number;
}

// Flattens the currently-visible tree into an ordered row list. A directory's
// children follow it only when its path is in `expanded`; a directory with no
// cached listing contributes no children (an empty listing, same as before).
// The traversal order and depth exactly reproduce the old recursive render.
export function flattenVisibleTree(
  roots: readonly WorkspaceRoot[],
  expanded: ReadonlySet<string>,
  children: Readonly<Record<string, DirEntry[]>>,
): TreeRow[] {
  const rows: TreeRow[] = [];

  const walk = (entry: DirEntry, depth: number): void => {
    rows.push({ entry, depth });
    if (entry.isDir && expanded.has(entry.path)) {
      for (const child of children[entry.path] ?? []) {
        walk(child, depth + 1);
      }
    }
  };

  for (const root of roots) {
    walk({ name: root.name, isDir: true, path: root.path }, 0);
  }

  return rows;
}
