//! Ripgrep-style recursive text search across the workspace roots.
//!
//! The engine walks every permitted root with the `ignore` crate (so hidden
//! files, `.gitignore`d paths, and other VCS-ignored entries are skipped just
//! as ripgrep skips them) and matches each file's lines with a `grep` searcher
//! driven by a regex matcher. A literal query is escaped into a pattern; a
//! regex query is used as written. Binary files are detected and skipped.
//!
//! Because each walk starts at a canonical root, every path the engine visits
//! is a descendant of that root; a defensive containment check drops anything
//! that somehow resolves outside all roots, so results never escape the
//! permitted set. Results are grouped per file and capped by a total-match
//! budget, which flips a `truncated` flag when it is reached, keeping any one
//! search bounded regardless of how large the workspace is.

use std::path::{Path, PathBuf};

use grep::matcher::Matcher;
use grep::regex::{RegexMatcher, RegexMatcherBuilder};
use grep::searcher::{BinaryDetection, Searcher, SearcherBuilder, Sink, SinkMatch};
use ignore::overrides::OverrideBuilder;
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

/// The total-match cap applied when a caller supplies no `max_results`.
const DEFAULT_MAX_RESULTS: u32 = 1000;

/// The options that shape a workspace search, mirrored by the frontend.
///
/// `case_sensitive` toggles case folding; `is_regex` chooses between treating
/// `query` as a regular expression and matching it as a literal string; the
/// two optional globs whitelist (`include_glob`) or blacklist (`exclude_glob`)
/// files by path; `max_results` bounds the total number of matches returned.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct SearchOptions {
    /// Whether the query matches case-sensitively.
    pub case_sensitive: bool,
    /// Whether the query is a regular expression (else a literal string).
    pub is_regex: bool,
    /// An optional glob that, when set, restricts the search to matching files.
    pub include_glob: Option<String>,
    /// An optional glob that, when set, excludes matching files.
    pub exclude_glob: Option<String>,
    /// An optional cap on the total number of matches returned.
    pub max_results: Option<u32>,
}

/// One match within a file, as reported across the IPC boundary.
///
/// `line` and `column` are 1-based (line by row, column by character within the
/// line); `line_text` is the full matching line with its terminator trimmed;
/// `match_start` and `match_end` are byte offsets of the match within
/// `line_text`, so the frontend can highlight the exact span.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct SearchMatch {
    /// The 1-based line number of the match.
    pub line: u32,
    /// The 1-based character column of the match's start within the line.
    pub column: u32,
    /// The full text of the matching line, without its line terminator.
    pub line_text: String,
    /// The byte offset of the match's start within `line_text`.
    pub match_start: u32,
    /// The byte offset of the match's end within `line_text`.
    pub match_end: u32,
}

/// Every match found in a single file, grouped for display.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct FileMatches {
    /// The absolute path of the file, always inside a permitted root.
    pub path: String,
    /// The matches within the file, in the order they were found.
    pub matches: Vec<SearchMatch>,
}

/// The complete result of a workspace search.
///
/// `total_matches` counts matches across every file; `truncated` is set when
/// the total-match cap was reached and further matches were not collected.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct SearchResults {
    /// The per-file groups of matches, in walk order.
    pub files: Vec<FileMatches>,
    /// The total number of matches across all files.
    pub total_matches: u32,
    /// Whether the match cap was hit and results were truncated.
    pub truncated: bool,
}

/// Errors produced while running a workspace search.
///
/// Marked `#[non_exhaustive]` so new failure modes can be added later without a
/// breaking change.
#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum SearchError {
    /// The query could not be compiled into a matcher.
    #[error("invalid search pattern")]
    Pattern(#[source] grep::regex::Error),

    /// An include or exclude glob could not be compiled.
    #[error("invalid glob pattern")]
    Glob(#[source] ignore::Error),

    /// A file could not be searched.
    #[error("search failed")]
    Search(#[source] std::io::Error),
}

/// Searches `query` across every path in `roots`, returning grouped matches.
///
/// Each root is walked with gitignore semantics (hidden and ignored files are
/// skipped) and searched line by line. Binary files are skipped. The total
/// number of matches is capped by `options.max_results` (or a default),
/// flipping [`SearchResults::truncated`] when the cap is reached.
///
/// # Errors
/// Returns [`SearchError::Pattern`] if the query is not a valid regex (in regex
/// mode), [`SearchError::Glob`] if an include/exclude glob is malformed, or
/// [`SearchError::Search`] if a file cannot be read while searching.
pub fn search_paths(
    roots: &[PathBuf],
    query: &str,
    options: &SearchOptions,
) -> Result<SearchResults, SearchError> {
    let mut results = SearchResults::default();
    if query.is_empty() || roots.is_empty() {
        return Ok(results);
    }

    let matcher = build_matcher(query, options)?;
    let cap = options.max_results.unwrap_or(DEFAULT_MAX_RESULTS);
    let mut searcher = SearcherBuilder::new()
        .binary_detection(BinaryDetection::quit(b'\x00'))
        .line_number(true)
        .build();

    for root in roots {
        if results.total_matches >= cap {
            results.truncated = true;
            break;
        }
        let overrides = build_overrides(root, options)?;
        let walk = WalkBuilder::new(root)
            .overrides(overrides)
            // Honor `.gitignore` (and `.ignore`) even when the root is not
            // itself a git repository, matching an editor's expectation that an
            // ignore file is respected wherever it sits.
            .require_git(false)
            .build();
        for entry in walk {
            if results.total_matches >= cap {
                results.truncated = true;
                break;
            }
            let Ok(entry) = entry else { continue };
            if !entry.file_type().is_some_and(|kind| kind.is_file()) {
                continue;
            }
            let path = entry.path();
            // Defensive: the walk only yields descendants of `root`, but never
            // return a path that does not sit inside a permitted root.
            if !roots.iter().any(|permitted| path.starts_with(permitted)) {
                continue;
            }

            let remaining = cap - results.total_matches;
            let mut sink = MatchSink::new(&matcher, remaining);
            searcher
                .search_path(&matcher, path, &mut sink)
                .map_err(SearchError::Search)?;
            let hits = sink.into_matches();
            if !hits.is_empty() {
                results.total_matches += u32::try_from(hits.len()).unwrap_or(u32::MAX);
                results.files.push(FileMatches {
                    path: path.to_string_lossy().into_owned(),
                    matches: hits,
                });
            }
            if results.total_matches >= cap {
                results.truncated = true;
                break;
            }
        }
    }

    Ok(results)
}

/// Builds the regex matcher for `query`, escaping it first in literal mode.
fn build_matcher(query: &str, options: &SearchOptions) -> Result<RegexMatcher, SearchError> {
    let pattern = if options.is_regex {
        query.to_owned()
    } else {
        regex::escape(query)
    };
    RegexMatcherBuilder::new()
        .case_insensitive(!options.case_sensitive)
        .build(&pattern)
        .map_err(SearchError::Pattern)
}

/// Builds the include/exclude override set for a single root.
///
/// An `include_glob` is a whitelist (only matching files are searched); an
/// `exclude_glob` is added as a negated pattern so matching files are dropped.
fn build_overrides(
    root: &Path,
    options: &SearchOptions,
) -> Result<ignore::overrides::Override, SearchError> {
    let mut builder = OverrideBuilder::new(root);
    if let Some(include) = &options.include_glob {
        if !include.is_empty() {
            builder.add(include).map_err(SearchError::Glob)?;
        }
    }
    if let Some(exclude) = &options.exclude_glob {
        if !exclude.is_empty() {
            builder
                .add(&format!("!{exclude}"))
                .map_err(SearchError::Glob)?;
        }
    }
    builder.build().map_err(SearchError::Glob)
}

/// Collects the matches found within one file, bounded by a remaining budget.
struct MatchSink<'m> {
    matcher: &'m RegexMatcher,
    matches: Vec<SearchMatch>,
    remaining: u32,
}

impl<'m> MatchSink<'m> {
    fn new(matcher: &'m RegexMatcher, remaining: u32) -> Self {
        Self {
            matcher,
            matches: Vec::new(),
            remaining,
        }
    }

    fn into_matches(self) -> Vec<SearchMatch> {
        self.matches
    }
}

impl Sink for MatchSink<'_> {
    type Error = std::io::Error;

    fn matched(
        &mut self,
        _searcher: &Searcher,
        mat: &SinkMatch<'_>,
    ) -> Result<bool, std::io::Error> {
        let line_number = u32::try_from(mat.line_number().unwrap_or(0)).unwrap_or(u32::MAX);
        let raw = String::from_utf8_lossy(mat.bytes());
        let line_text = raw.trim_end_matches(['\n', '\r']);
        let haystack = line_text.as_bytes();

        // A matching "line block" can contain several matches; report each.
        let mut at = 0usize;
        while at <= haystack.len() {
            let found = self
                .matcher
                .find_at(haystack, at)
                .map_err(|err| std::io::Error::other(err.to_string()))?;
            let Some(found) = found else { break };
            let start = found.start();
            let end = found.end();
            self.matches.push(SearchMatch {
                line: line_number,
                column: char_column(line_text, start),
                line_text: line_text.to_owned(),
                match_start: u32::try_from(start).unwrap_or(u32::MAX),
                match_end: u32::try_from(end).unwrap_or(u32::MAX),
            });
            self.remaining -= 1;
            if self.remaining == 0 {
                return Ok(false);
            }
            at = if end > start { end } else { end + 1 };
        }
        Ok(true)
    }
}

/// Returns the 1-based character column of `byte_offset` within `line`.
fn char_column(line: &str, byte_offset: usize) -> u32 {
    let chars = line
        .get(..byte_offset)
        .map_or(0, |prefix| prefix.chars().count());
    u32::try_from(chars).unwrap_or(u32::MAX).saturating_add(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Writes `contents` to `dir/name`, creating parents as needed.
    fn write(dir: &Path, name: &str, contents: &str) {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).expect("create parents");
        }
        std::fs::write(path, contents).expect("write file");
    }

    /// The default (literal, case-insensitive, uncapped) options.
    fn opts() -> SearchOptions {
        SearchOptions::default()
    }

    #[test]
    fn finds_a_literal_match_with_line_and_column() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "a.txt", "first line\nhello needle here\nlast\n");
        let roots = vec![dir.path().to_path_buf()];

        let mut options = opts();
        options.case_sensitive = true;
        let results = search_paths(&roots, "needle", &options).expect("search");

        assert_eq!(results.total_matches, 1);
        assert_eq!(results.files.len(), 1);
        let file = &results.files[0];
        assert!(file.path.ends_with("a.txt"));
        let hit = &file.matches[0];
        assert_eq!(hit.line, 2);
        // "hello " is 6 characters, so the match starts at column 7.
        assert_eq!(hit.column, 7);
        assert_eq!(hit.line_text, "hello needle here");
        assert_eq!(hit.match_start, 6);
        assert_eq!(hit.match_end, 12);
    }

    #[test]
    fn regex_mode_matches() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "code.rs", "let x = 42;\nlet y = 7;\n");
        let roots = vec![dir.path().to_path_buf()];

        let mut options = opts();
        options.is_regex = true;
        let results = search_paths(&roots, r"\d+", &options).expect("search");

        // Two number literals, 42 and 7.
        assert_eq!(results.total_matches, 2);

        // The same pattern taken literally (not as a regex) finds nothing.
        let literal = search_paths(&roots, r"\d+", &opts()).expect("literal search");
        assert_eq!(literal.total_matches, 0);
    }

    #[test]
    fn case_sensitivity_changes_results() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "a.txt", "Needle\nneedle\nNEEDLE\n");
        let roots = vec![dir.path().to_path_buf()];

        let mut sensitive = opts();
        sensitive.case_sensitive = true;
        let sensitive = search_paths(&roots, "needle", &sensitive).expect("sensitive");
        assert_eq!(sensitive.total_matches, 1);

        let insensitive = search_paths(&roots, "needle", &opts()).expect("insensitive");
        assert_eq!(insensitive.total_matches, 3);
    }

    #[test]
    fn respects_gitignore() {
        let dir = tempfile::tempdir().expect("temp dir");
        // A `.gitignore` that ignores `secret.txt`, and the file itself.
        write(dir.path(), ".gitignore", "secret.txt\n");
        write(dir.path(), "secret.txt", "needle in the ignored file\n");
        write(dir.path(), "visible.txt", "needle in the visible file\n");
        let roots = vec![dir.path().to_path_buf()];

        let results = search_paths(&roots, "needle", &opts()).expect("search");

        assert_eq!(results.total_matches, 1);
        assert!(results.files[0].path.ends_with("visible.txt"));
    }

    #[test]
    fn total_match_cap_truncates() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(
            dir.path(),
            "many.txt",
            "needle\nneedle\nneedle\nneedle\nneedle\n",
        );
        let roots = vec![dir.path().to_path_buf()];

        let mut options = opts();
        options.max_results = Some(2);
        let results = search_paths(&roots, "needle", &options).expect("search");

        assert_eq!(results.total_matches, 2);
        assert!(results.truncated);

        // Without a cap the full set of five matches is returned.
        let full = search_paths(&roots, "needle", &opts()).expect("uncapped");
        assert_eq!(full.total_matches, 5);
        assert!(!full.truncated);
    }

    #[test]
    fn results_never_escape_the_roots() {
        // A root that is a subdirectory, with a sibling file outside it that
        // also matches. The search must never reach the outside file.
        let base = tempfile::tempdir().expect("temp dir");
        let root = base.path().join("root");
        std::fs::create_dir(&root).expect("mkdir root");
        write(&root, "inside.txt", "needle inside\n");
        write(base.path(), "outside.txt", "needle outside\n");
        let roots = vec![root.canonicalize().expect("canon root")];

        let results = search_paths(&roots, "needle", &opts()).expect("search");

        assert_eq!(results.total_matches, 1);
        for file in &results.files {
            assert!(
                roots.iter().any(|r| Path::new(&file.path).starts_with(r)),
                "result {} escaped the roots",
                file.path
            );
            assert!(file.path.ends_with("inside.txt"));
        }
    }

    #[test]
    fn include_and_exclude_globs_filter_files() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "a.rs", "needle\n");
        write(dir.path(), "b.txt", "needle\n");
        let roots = vec![dir.path().to_path_buf()];

        // Include only Rust files.
        let mut include = opts();
        include.include_glob = Some("*.rs".to_owned());
        let included = search_paths(&roots, "needle", &include).expect("include search");
        assert_eq!(included.total_matches, 1);
        assert!(included.files[0].path.ends_with("a.rs"));

        // Exclude Rust files.
        let mut exclude = opts();
        exclude.exclude_glob = Some("*.rs".to_owned());
        let excluded = search_paths(&roots, "needle", &exclude).expect("exclude search");
        assert_eq!(excluded.total_matches, 1);
        assert!(excluded.files[0].path.ends_with("b.txt"));
    }

    #[test]
    fn empty_query_returns_no_matches() {
        let dir = tempfile::tempdir().expect("temp dir");
        write(dir.path(), "a.txt", "needle\n");
        let roots = vec![dir.path().to_path_buf()];

        let results = search_paths(&roots, "", &opts()).expect("search");
        assert_eq!(results.total_matches, 0);
        assert!(results.files.is_empty());
    }
}
