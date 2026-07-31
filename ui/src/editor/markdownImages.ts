// Resolves the image sources found in a rendered Markdown document preview to
// something the webview can load. Pure string work (no DOM, no IPC) so the
// remote-vs-local decision and the path join are unit testable; the preview
// applies the result and fetches local files over IPC.
//
// A remote or already-inline source (http/https/protocol-relative/data/file
// URL) is left untouched - the browser loads it directly under the CSP. A local
// source is resolved to an absolute host path, relative to the Markdown file's
// own directory, which the backend then reads (validated against the workspace
// roots) and returns as a data URI.
import { dirname, joinPath } from "../services/path";

// Prefixes that mark a source the browser loads on its own; these are never
// rewritten to a local path.
const NON_LOCAL_PREFIXES = ["http://", "https://", "//", "data:", "file:"];

// Returns the absolute host path for a local image `rawSrc` referenced from the
// Markdown file at `filePath`, or null when the source is remote/inline (load it
// as-is) or cannot be resolved (a relative source with no known file path).
export function resolveImageSrc(
  filePath: string | undefined,
  rawSrc: string,
): string | null {
  const src = rawSrc.trim();
  if (src === "") {
    return null;
  }
  const lower = src.toLowerCase();
  if (NON_LOCAL_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
    return null;
  }
  // Markdown normalizes link targets with percent-encoding (a space becomes
  // %20); decode back to a real path. `decodeURI` leaves separators intact.
  let decoded = src;
  try {
    decoded = decodeURI(src);
  } catch {
    decoded = src;
  }
  // An already-absolute path (Windows drive, or a POSIX/UNC root) is used as-is;
  // the backend still validates it against the workspace roots before reading.
  if (/^[A-Za-z]:[\\/]/.test(decoded) || decoded.startsWith("/") || decoded.startsWith("\\")) {
    return decoded;
  }
  // A relative source needs the file's directory to anchor it; without a file
  // path (an untitled buffer) it cannot be resolved.
  if (!filePath) {
    return null;
  }
  const dir = dirname(filePath);
  // Normalize the relative part's separators to the file's style so a Markdown
  // `images/a.png` becomes `images\a.png` under a Windows path (and vice versa),
  // keeping the joined path in one consistent separator style.
  const isWindows = dir.includes("\\") || /^[A-Za-z]:/.test(dir);
  const normalized = isWindows
    ? decoded.replace(/\//g, "\\")
    : decoded.replace(/\\/g, "/");
  return joinPath(dir, normalized);
}
