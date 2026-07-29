// The Search view: global text search across the workspace roots, in the
// primary side bar alongside the Explorer. A query box with case-sensitive and
// regex toggles (and optional include/exclude globs) drives the Rust
// `search_workspace` command; results are grouped by file, and clicking a match
// opens that file in an editor tab scrolled to the line and column.
//
// The view state lives in module-local signals rather than a store - the same
// lean pattern the Explorer uses - since this component is the only reader. The
// query is debounced so a burst of keystrokes issues one search, not one per
// key.
import { For, Show, createSignal, onCleanup } from "solid-js";

import { openFile } from "../services/editor";
import {
  searchWorkspace,
  type FileMatches,
  type SearchMatch,
  type SearchResults,
} from "../services/search";

// How long the query rests before a search fires, coalescing keystrokes.
const DEBOUNCE_MS = 250;

const [query, setQuery] = createSignal("");
const [caseSensitive, setCaseSensitive] = createSignal(false);
const [isRegex, setIsRegex] = createSignal(false);
const [includeGlob, setIncludeGlob] = createSignal("");
const [excludeGlob, setExcludeGlob] = createSignal("");
const [results, setResults] = createSignal<SearchResults | undefined>(undefined);
const [searching, setSearching] = createSignal(false);
const [errorText, setErrorText] = createSignal<string | undefined>(undefined);

// Runs a search for the current query and options, updating the results signal.
// An empty query clears the results without hitting the backend.
async function runSearch(): Promise<void> {
  const text = query();
  if (text.length === 0) {
    setResults(undefined);
    setErrorText(undefined);
    return;
  }
  setSearching(true);
  try {
    const next = await searchWorkspace(text, {
      caseSensitive: caseSensitive(),
      isRegex: isRegex(),
      includeGlob: includeGlob(),
      excludeGlob: excludeGlob(),
    });
    setResults(next);
    setErrorText(undefined);
  } catch (err) {
    setResults(undefined);
    setErrorText(String(err));
  } finally {
    setSearching(false);
  }
}

// The final path component of an absolute path, for the file group header.
function basename(path: string): string {
  const parts = path.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts.at(-1) ?? path;
}

// The directory portion of an absolute path, shown dimmed beside the file name.
function dirname(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  const at = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return at > 0 ? trimmed.slice(0, at) : "";
}

// Splits a matching line into the text before, inside, and after the match, so
// the matched span can be emphasized. Offsets are byte positions from the
// backend; for the common ASCII case they coincide with string indices.
function splitMatch(match: SearchMatch): [string, string, string] {
  const { lineText, matchStart, matchEnd } = match;
  return [
    lineText.slice(0, matchStart),
    lineText.slice(matchStart, matchEnd),
    lineText.slice(matchEnd),
  ];
}

// One file's group: a header with the file name, then a row per match.
function FileGroup(props: { file: FileMatches }) {
  return (
    <div class="vibbi-search-group">
      <div class="vibbi-search-file" title={props.file.path}>
        <span class="vibbi-search-file-name">{basename(props.file.path)}</span>
        <span class="vibbi-search-file-dir">{dirname(props.file.path)}</span>
        <span class="vibbi-search-count">{props.file.matches.length}</span>
      </div>
      <For each={props.file.matches}>
        {(match) => {
          const [before, hit, after] = splitMatch(match);
          return (
            <button
              type="button"
              class="vibbi-search-match"
              title={`Line ${match.line}, Column ${match.column}`}
              onClick={() =>
                void openFile(props.file.path, match.line, match.column)
              }
            >
              <span class="vibbi-search-line-no">{match.line}</span>
              <span class="vibbi-search-preview">
                {before}
                <mark class="vibbi-search-hit">{hit}</mark>
                {after}
              </span>
            </button>
          );
        }}
      </For>
    </div>
  );
}

export default function Search() {
  let timer: number | undefined;

  // Debounce a query or option change into a single search.
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void runSearch(), DEBOUNCE_MS);
  };

  onCleanup(() => window.clearTimeout(timer));

  const onInput = (event: InputEvent) => {
    setQuery((event.currentTarget as HTMLInputElement).value);
    schedule();
  };

  return (
    <div class="vibbi-search">
      <div class="vibbi-search-controls">
        <div class="vibbi-search-inputrow">
          <input
            type="text"
            class="vibbi-search-input"
            placeholder="Search"
            value={query()}
            onInput={onInput}
          />
          <button
            type="button"
            class="vibbi-search-toggle"
            classList={{ active: caseSensitive() }}
            title="Match Case"
            aria-pressed={caseSensitive()}
            onClick={() => {
              setCaseSensitive((on) => !on);
              schedule();
            }}
          >
            Aa
          </button>
          <button
            type="button"
            class="vibbi-search-toggle"
            classList={{ active: isRegex() }}
            title="Use Regular Expression"
            aria-pressed={isRegex()}
            onClick={() => {
              setIsRegex((on) => !on);
              schedule();
            }}
          >
            .*
          </button>
        </div>
        <input
          type="text"
          class="vibbi-search-glob"
          placeholder="files to include (e.g. *.rs)"
          value={includeGlob()}
          onInput={(event) => {
            setIncludeGlob(event.currentTarget.value);
            schedule();
          }}
        />
        <input
          type="text"
          class="vibbi-search-glob"
          placeholder="files to exclude"
          value={excludeGlob()}
          onInput={(event) => {
            setExcludeGlob(event.currentTarget.value);
            schedule();
          }}
        />
      </div>

      <div class="vibbi-search-results">
        <Show when={errorText()}>
          <div class="vibbi-search-status error">{errorText()}</div>
        </Show>
        <Show when={searching()}>
          <div class="vibbi-search-status">Searching...</div>
        </Show>
        <Show when={results()}>
          {(res) => (
            <>
              <div class="vibbi-search-summary">
                {res().totalMatches === 0
                  ? "No results"
                  : `${res().totalMatches} result${res().totalMatches === 1 ? "" : "s"} in ${res().files.length} file${res().files.length === 1 ? "" : "s"}`}
                <Show when={res().truncated}> (truncated)</Show>
              </div>
              <For each={res().files}>
                {(file) => <FileGroup file={file} />}
              </For>
            </>
          )}
        </Show>
      </div>
    </div>
  );
}
