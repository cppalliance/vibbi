// Pure path <-> `file://` URI helpers for the LSP client. Language servers speak
// URIs, not OS paths, so the editor converts a workspace path to a URI before
// handing it to the server and picks the workspace root a file belongs to. Kept
// free of any IPC or CodeMirror so the conversions are unit testable; the
// Windows verbatim prefix and backslash separators are the tricky cases.

// Converts an absolute OS `path` to a `file://` URI a language server accepts.
//
// Handles Windows drive paths (`C:\a\b` -> `file:///C:/a/b`), the verbatim
// `\\?\` prefix that canonicalized Windows paths carry (stripped), and POSIX
// paths (`/a/b` -> `file:///a/b`). Each path segment is percent-encoded (so
// spaces and other reserved characters are escaped) except a leading Windows
// drive letter, whose colon must stay literal for the server to resolve it.
export function pathToFileUri(path: string): string {
  const normalized = path.replace(/^\\\\\?\\/, "").replace(/\\/g, "/");
  const isWindowsDrive = /^[A-Za-z]:/.test(normalized);
  const segments = normalized.split("/").map((segment, index) => {
    // Preserve the drive segment ("C:") verbatim; encode everything else.
    if (isWindowsDrive && index === 0) {
      return segment;
    }
    return encodeURIComponent(segment);
  });
  const body = segments.join("/");
  return isWindowsDrive ? `file:///${body}` : `file://${body}`;
}

// Picks the workspace root that `path` lives in, from `rootPaths`. Returns the
// longest matching root (so a nested root wins over its parent); when no root
// contains the path, falls back to the first root, or null when there are none.
// Comparison normalizes separators and case (Windows paths are case-insensitive)
// but the returned value is the original, unmodified root string.
export function workspaceRootFor(
  path: string,
  rootPaths: readonly string[],
): string | null {
  const normalize = (value: string): string =>
    value.replace(/^\\\\\?\\/, "").replace(/\\/g, "/").toLowerCase();
  const target = normalize(path);
  let best: string | null = null;
  let bestLength = -1;
  for (const root of rootPaths) {
    const normalizedRoot = normalize(root);
    const prefix = normalizedRoot.endsWith("/")
      ? normalizedRoot
      : `${normalizedRoot}/`;
    if (
      (target === normalizedRoot || target.startsWith(prefix)) &&
      normalizedRoot.length > bestLength
    ) {
      best = root;
      bestLength = normalizedRoot.length;
    }
  }
  return best ?? rootPaths[0] ?? null;
}
