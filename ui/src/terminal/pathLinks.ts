// Pure detection of file-path links in a single line of terminal text. The
// terminal link provider (see panel.ts) reads a buffer row as a string, calls
// `findPathLinks` to locate the paths, and turns each range into a clickable
// xterm link that opens the file in the editor. Keeping the detection pure and
// DOM-free means it is unit-tested without a terminal, and the wiring in the
// panel stays a thin adapter over these ranges.
//
// Scope is deliberately conservative to avoid turning ordinary prose into
// links: only Windows absolute paths (`C:\...` / `C:/...`, the vibbi host is
// Windows) and quoted paths are recognised, each with an optional `:line:col`
// suffix. A bare word never matches because a match must start with a drive
// letter and a separator (or be wrapped in quotes and look like a path).

// A detected file-path link within a line. `start`/`end` are character offsets
// into the line (0-based, `end` exclusive) so the caller can map them onto
// xterm's 1-based buffer columns. `line`/`column` are 1-based and present only
// when a `:line:col` (or `:line`) suffix was found.
export interface PathLink {
  readonly start: number;
  readonly end: number;
  readonly path: string;
  readonly line?: number;
  readonly column?: number;
}

// An unquoted Windows absolute path: a drive letter, `:`, a separator, then any
// run of non-whitespace path characters. The negative lookbehind stops a URL
// scheme (`https://`) or a number from being misread as a `drive:` token, since
// there a letter or digit precedes the colon. Colons are allowed in the body so
// a trailing `:line:col` is captured in one match and peeled off afterwards.
const UNQUOTED_PATH = /(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|?*\r\n]*/g;

// A double-quoted span; its inner text may contain spaces and is treated as a
// path only when it `looksLikePath`.
const QUOTED_SPAN = /"([^"\r\n]+)"/g;

// A drive-letter absolute prefix (`C:\` or `C:/`).
const WINDOWS_ABS_PREFIX = /^[A-Za-z]:[\\/]/;

// A UNC share prefix (`\\server\share`).
const UNC_PREFIX = /^\\\\/;

// Sentence and bracket punctuation trimmed from the end of a matched token so a
// path written mid-prose ("see C:\a\b.ts.") does not swallow the period. The
// colon is excluded because it introduces the `:line:col` suffix.
const TRAILING_PUNCT = /[.,;!?)\]}'"]+$/;

// Splits a trailing `:line` or `:line:col` suffix off a token. The lazy path
// group stops at the first position where the optional numeric suffix reaches
// the end, so the drive colon is never mistaken for a line separator.
const LINE_COL = /^(.*?)(?::(\d+)(?::(\d+))?)?$/;

// The path fields parsed out of a single matched token (already located within
// the line). `length` is the token length after trimming trailing punctuation,
// used by the caller to compute the link's end offset.
interface ParsedToken {
  readonly path: string;
  readonly length: number;
  readonly line?: number;
  readonly column?: number;
}

// Whether a quoted span's inner text is path-like enough to link, so ordinary
// quoted prose ("hello world") is left alone.
function looksLikePath(text: string): boolean {
  if (WINDOWS_ABS_PREFIX.test(text) || UNC_PREFIX.test(text)) {
    return true;
  }
  return text.includes("\\") && /\.[A-Za-z0-9]+/.test(text);
}

// Trims trailing punctuation from `raw`, then peels an optional `:line:col`
// suffix, returning the bare path plus any coordinates and the trimmed length.
function parseToken(raw: string): ParsedToken {
  const trimmed = raw.replace(TRAILING_PUNCT, "");
  const match = LINE_COL.exec(trimmed);
  if (!match || match[1] === undefined) {
    return { path: trimmed, length: trimmed.length };
  }
  const line = match[2] !== undefined ? Number.parseInt(match[2], 10) : undefined;
  const column = match[3] !== undefined ? Number.parseInt(match[3], 10) : undefined;
  const result: ParsedToken = { path: match[1], length: trimmed.length };
  return {
    ...result,
    ...(line !== undefined ? { line } : {}),
    ...(column !== undefined ? { column } : {}),
  };
}

// Builds a `PathLink` at `start` from a parsed token, omitting absent
// coordinates so links without a suffix carry no `line`/`column` keys.
function toLink(start: number, parsed: ParsedToken): PathLink {
  const base: PathLink = { start, end: start + parsed.length, path: parsed.path };
  return {
    ...base,
    ...(parsed.line !== undefined ? { line: parsed.line } : {}),
    ...(parsed.column !== undefined ? { column: parsed.column } : {}),
  };
}

// Finds every file-path link in `line`, sorted by start offset. Quoted paths
// are matched first and their spans reserved so the unquoted scan does not
// re-detect the drive-letter fragment inside the quotes.
export function findPathLinks(line: string): PathLink[] {
  const links: PathLink[] = [];
  const reserved: Array<readonly [number, number]> = [];

  for (const match of line.matchAll(QUOTED_SPAN)) {
    const inner = match[1];
    const spanStart = match.index;
    if (inner === undefined || spanStart === undefined || !looksLikePath(inner)) {
      continue;
    }
    const parsed = parseToken(inner);
    if (parsed.path.length === 0) {
      continue;
    }
    links.push(toLink(spanStart + 1, parsed));
    reserved.push([spanStart, spanStart + match[0].length]);
  }

  for (const match of line.matchAll(UNQUOTED_PATH)) {
    const start = match.index;
    if (start === undefined) {
      continue;
    }
    if (reserved.some(([from, to]) => start >= from && start < to)) {
      continue;
    }
    const parsed = parseToken(match[0]);
    if (parsed.path.length === 0) {
      continue;
    }
    links.push(toLink(start, parsed));
  }

  links.sort((a, b) => a.start - b.start);
  return links;
}
