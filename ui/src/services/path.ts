// Shared path string helpers. Kept dependency-free (pure string work) so any
// service or panel can reuse them without pulling in the editor or fs services.

// The final path component of an absolute path (Windows or POSIX separators),
// e.g. the file name used as a document's tab title.
export function basename(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.at(-1) ?? path;
}
