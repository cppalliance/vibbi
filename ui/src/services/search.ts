// The search service: the frontend's boundary to the Rust `search_workspace`
// command. The backend walks every permitted root (gitignore-aware, binary
// files skipped) and returns matches grouped by file; this module invokes it
// and normalizes the snake_case wire shape into the camelCase types the Search
// view consumes. The pure `toRawOptions` / `normalizeResults` helpers are kept
// separate from `invoke` so they can be unit tested without Tauri.
import { invoke } from "@tauri-apps/api/core";

// The options that shape a search, mirroring the Rust `SearchOptions`. The two
// globs and the cap are optional; omitting them searches every file with the
// backend's default match cap.
export interface SearchOptions {
  readonly caseSensitive: boolean;
  readonly isRegex: boolean;
  readonly includeGlob?: string;
  readonly excludeGlob?: string;
  readonly maxResults?: number;
}

// One match within a file. `line` and `column` are 1-based; `matchStart` and
// `matchEnd` are byte offsets of the match within `lineText`, for highlighting.
export interface SearchMatch {
  readonly line: number;
  readonly column: number;
  readonly lineText: string;
  readonly matchStart: number;
  readonly matchEnd: number;
}

// Every match found in a single file, grouped for display.
export interface FileMatches {
  readonly path: string;
  readonly matches: readonly SearchMatch[];
}

// The complete result of a search: the per-file groups, the total match count,
// and whether the backend's match cap truncated the results.
export interface SearchResults {
  readonly files: readonly FileMatches[];
  readonly totalMatches: number;
  readonly truncated: boolean;
}

// The snake_case options shape the Rust command deserializes. `null` is sent
// for an absent glob or cap so serde maps it to `Option::None`.
interface RawSearchOptions {
  readonly case_sensitive: boolean;
  readonly is_regex: boolean;
  readonly include_glob: string | null;
  readonly exclude_glob: string | null;
  readonly max_results: number | null;
}

// The snake_case wire shapes the Rust command serializes.
interface RawSearchMatch {
  readonly line: number;
  readonly column: number;
  readonly line_text: string;
  readonly match_start: number;
  readonly match_end: number;
}

interface RawFileMatches {
  readonly path: string;
  readonly matches: readonly RawSearchMatch[];
}

interface RawSearchResults {
  readonly files: readonly RawFileMatches[];
  readonly total_matches: number;
  readonly truncated: boolean;
}

// Converts camelCase options into the snake_case argument the Rust command
// expects. An empty or absent glob is sent as `null` so it is not applied.
export function toRawOptions(options: SearchOptions): RawSearchOptions {
  return {
    case_sensitive: options.caseSensitive,
    is_regex: options.isRegex,
    include_glob: options.includeGlob ? options.includeGlob : null,
    exclude_glob: options.excludeGlob ? options.excludeGlob : null,
    max_results: options.maxResults ?? null,
  };
}

// Normalizes the backend's snake_case results into the camelCase types the UI
// consumes. Pure, so the Search view logic can be tested without invoking Tauri.
export function normalizeResults(raw: RawSearchResults): SearchResults {
  return {
    files: raw.files.map((file) => ({
      path: file.path,
      matches: file.matches.map((match) => ({
        line: match.line,
        column: match.column,
        lineText: match.line_text,
        matchStart: match.match_start,
        matchEnd: match.match_end,
      })),
    })),
    totalMatches: raw.total_matches,
    truncated: raw.truncated,
  };
}

// Runs a workspace search for `query` with `options`, returning grouped matches.
// The backend validates every path against the permitted roots, so results
// never escape the workspace.
export async function searchWorkspace(
  query: string,
  options: SearchOptions,
): Promise<SearchResults> {
  const raw = await invoke<RawSearchResults>("search_workspace", {
    query,
    options: toRawOptions(options),
  });
  return normalizeResults(raw);
}
