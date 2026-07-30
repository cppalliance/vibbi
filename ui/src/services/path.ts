// Shared path string helpers. Kept dependency-free (pure string work) so any
// service or panel can reuse them without pulling in the editor or fs services.

// The final path component of an absolute path (Windows or POSIX separators),
// e.g. the file name used as a document's tab title.
export function basename(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.at(-1) ?? path;
}

// The parent directory of a path (Windows or POSIX separators): everything up
// to, but not including, the final component. A path with no separator (or only
// a trailing one) returns itself. The original separator style is preserved so
// the result still names a real location on the host.
export function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx > 0 ? trimmed.slice(0, idx) : trimmed;
}

// Joins a directory path and a child name, using the separator style `dir`
// already uses: a backslash for a Windows path, a forward slash otherwise. This
// matters because Windows canonical paths are verbatim (`\\?\C:\...`), and in a
// verbatim path a forward slash is NOT a separator - it becomes part of the
// name and makes the path invalid. Any trailing separator on `dir` is dropped
// first so the result never doubles up.
export function joinPath(dir: string, name: string): string {
  const trimmed = dir.replace(/[\\/]+$/, "");
  const separator = trimmed.includes("\\") ? "\\" : "/";
  return `${trimmed}${separator}${name}`;
}
