// Pure file-tree icon selection. This module answers one question - "which
// material-icon-theme icon represents this tree entry?" - and does it without
// touching the DOM, so it is unit-testable and reusable.
//
// The name/extension -> icon mapping is not invented here: it is taken straight
// from material-icon-theme's own `generateManifest()`, the same manifest VS Code
// consumes. We read the manifest's lookup tables (exact file names, file
// extensions, folder names, and the default file/folder icons) once at module
// load and resolve against them with the same precedence the extension uses:
// an exact (case-insensitive) file/folder name wins, then the longest matching
// compound extension, then the default. The result is an icon *id* (e.g.
// "typescript", "folder-src-open"); turning that id into a rendered SVG is the
// separate, DOM-facing concern of `iconSvgs.ts`.
import { generateManifest, type Manifest } from "material-icon-theme";

// A single, deterministic manifest. An empty `activeIconPack` keeps the mapping
// stable and framework-pack-independent (no Angular/React pack clones swapping
// icons out from under the tests).
const manifest: Manifest = generateManifest({ activeIconPack: "" });

const fileExtensions: Readonly<Record<string, string>> =
  manifest.fileExtensions ?? {};
const fileNames: Readonly<Record<string, string>> = manifest.fileNames ?? {};
const folderNames: Readonly<Record<string, string>> = manifest.folderNames ?? {};
const folderNamesExpanded: Readonly<Record<string, string>> =
  manifest.folderNamesExpanded ?? {};

// The manifest's own defaults, used as the fallback for anything unrecognised.
export const DEFAULT_FILE_ICON = manifest.file ?? "file";
export const DEFAULT_FOLDER_ICON = manifest.folder ?? "folder";
export const DEFAULT_FOLDER_OPEN_ICON = manifest.folderExpanded ?? "folder-open";

// The last path segment of a name or path, tolerating either slash and a
// trailing separator. Kept local so this module stays free of other imports.
export function baseName(pathOrName: string): string {
  return pathOrName.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
}

// Resolves a file's icon id: exact file name first, then the longest matching
// compound extension (so "a.test.ts" prefers a "test.ts" icon over a "ts" one),
// then the default file icon.
function fileIconName(name: string): string {
  const base = baseName(name).toLowerCase();
  const byName = fileNames[base];
  if (byName) {
    return byName;
  }
  const parts = base.split(".");
  for (let i = 1; i < parts.length; i += 1) {
    const ext = parts.slice(i).join(".");
    const byExt = fileExtensions[ext];
    if (byExt) {
      return byExt;
    }
  }
  return DEFAULT_FILE_ICON;
}

// Resolves a folder's icon id from its name, honouring the open/closed variant,
// falling back to the default (open) folder icon.
function folderIconName(name: string, expanded: boolean): string {
  const base = baseName(name).toLowerCase();
  const map = expanded ? folderNamesExpanded : folderNames;
  const byName = map[base];
  if (byName) {
    return byName;
  }
  return expanded ? DEFAULT_FOLDER_OPEN_ICON : DEFAULT_FOLDER_ICON;
}

// The one entry point: the material-icon-theme icon id for a tree entry. Pure -
// no DOM, deterministic for a given (name, isDir, expanded).
export function iconForEntry(
  name: string,
  isDir: boolean,
  expanded: boolean,
): string {
  return isDir ? folderIconName(name, expanded) : fileIconName(name);
}
