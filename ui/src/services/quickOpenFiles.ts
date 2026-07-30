// Pure presentation helpers for the Ctrl+P "Go to File" switcher: turning the
// absolute file paths the backend enumerates into quick-pick rows that show the
// file name with its workspace-relative directory dimmed beside it (the same
// shape VS Code / Cursor use). Kept free of Solid, the dock, and IPC so the
// path math is unit-testable in isolation.
import { fuzzyFilter } from "../commands/fuzzy";
import type { WorkspaceRoot } from "./fs";
import { basename } from "./path";
import type { QuickPickItem } from "./quickOpen";

// Normalizes path separators to "/" and trims any trailing slash, so Windows
// and POSIX paths compare and display uniformly.
function normalize(path: string): string {
  return path.replace(/\\/g, "/").replace(/\/+$/, "");
}

// Displays `path` relative to the deepest workspace root that contains it,
// prefixed with that root's name (e.g. `vibbi/ui/src/app.ts`). Falls back to
// the normalized absolute path when no root contains it. "Deepest" so a nested
// root wins over an ancestor root that also contains the file.
export function displayPath(
  path: string,
  roots: readonly WorkspaceRoot[],
): string {
  const norm = normalize(path);
  let best: { readonly prefixLen: number; readonly display: string } | undefined;
  for (const root of roots) {
    const rootPath = normalize(root.path);
    if (norm !== rootPath && !norm.startsWith(`${rootPath}/`)) {
      continue;
    }
    const sub = norm.slice(rootPath.length).replace(/^\/+/, "");
    const display = sub ? `${root.name}/${sub}` : root.name;
    if (!best || rootPath.length > best.prefixLen) {
      best = { prefixLen: rootPath.length, display };
    }
  }
  return best ? best.display : norm;
}

// Builds a quick-pick row for a file path: the file name as the label and its
// containing directory (workspace-relative) as the dimmed description. `id` is
// the original absolute path, so accepting the row opens exactly that file.
export function fileQuickPickItem(
  path: string,
  roots: readonly WorkspaceRoot[],
): QuickPickItem {
  const display = displayPath(path, roots);
  const cut = display.lastIndexOf("/");
  const description = cut >= 0 ? display.slice(0, cut) : undefined;
  return {
    id: path,
    label: basename(path),
    ...(description ? { description } : {}),
  };
}

// The key a file row is fuzzy-matched on: its workspace-relative path (the
// directory joined with the file name). Matching the whole path - not just the
// file name - is how VS Code / Cursor's Ctrl+P behaves, so typing part of a
// directory narrows the list too.
function filePathKey(item: QuickPickItem): string {
  return item.description ? `${item.description}/${item.label}` : item.label;
}

// Fuzzy-filters file quick-pick rows by their workspace-relative path. Passed as
// the quick-pick's `filter` so Ctrl+P ranks on the full path rather than the
// default filter's file-name-only match.
export function filterFilesByPath(
  items: readonly QuickPickItem[],
  query: string,
): QuickPickItem[] {
  return fuzzyFilter(items, query, filePathKey);
}
