//! Address-bar input normalization.
//!
//! [`resolve_address`] turns whatever a user types into a URL to load. It adds
//! a scheme to a bare host, passes a full URL through unchanged, and sends
//! anything that is not plausibly a URL to a search engine. The function is
//! pure - no IO, no webview - so it is the load-bearing decision the backend
//! makes before every address-bar navigation, and it is unit tested directly.

use std::net::IpAddr;

use url::Url;

/// The default search engine, applied when input is not a URL.
///
/// A base URL whose `q` query parameter carries the search terms.
pub const DEFAULT_SEARCH_BASE: &str = "https://duckduckgo.com/";

/// How [`resolve_address`] interpreted its input.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AddressKind {
    /// The input was treated as a URL (either already complete or a bare host
    /// that received an `https://` scheme).
    Url,
    /// The input was not a URL and was turned into a search-engine query.
    Search,
}

/// The outcome of normalizing address-bar input.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedAddress {
    /// The URL to navigate the webview to.
    pub url: String,
    /// How the input was interpreted.
    pub kind: AddressKind,
}

/// Schemes accepted as an already-complete URL, so a bare `word:thing` (for
/// example `localhost:3000`, which `Url` parses with scheme `localhost`) is not
/// mistaken for one.
const PASSTHROUGH_SCHEMES: [&str; 7] = [
    "http",
    "https",
    "file",
    "about",
    "data",
    "ftp",
    "view-source",
];

/// Normalizes address-bar `input` into a URL to load, using the default search
/// engine ([`DEFAULT_SEARCH_BASE`]) for non-URL input.
///
/// See [`resolve_address_with`] for the full set of rules.
#[must_use]
pub fn resolve_address(input: &str) -> ResolvedAddress {
    resolve_address_with(input, DEFAULT_SEARCH_BASE)
}

/// Normalizes address-bar `input` into a URL to load, sending non-URL input to
/// the search engine at `search_base`.
///
/// The rules, in order:
/// - Surrounding whitespace is trimmed.
/// - Empty input resolves to `about:blank`.
/// - Input that parses as a URL with a web scheme (`http`, `https`, `file`, and
///   the like) passes through unchanged.
/// - Input that looks like a bare host (`example.com`, `localhost:3000`,
///   `127.0.0.1`, `example.com/path`) gets an `https://` scheme.
/// - Anything else becomes a search query against `search_base`.
///
/// If `search_base` is not itself a valid base URL, the query is returned
/// unresolved as a last resort; callers pass a constant, so this does not occur
/// in practice.
#[must_use]
pub fn resolve_address_with(input: &str, search_base: &str) -> ResolvedAddress {
    let trimmed = input.trim();

    if trimmed.is_empty() {
        return ResolvedAddress {
            url: "about:blank".to_owned(),
            kind: AddressKind::Url,
        };
    }

    if let Some(url) = parse_passthrough(trimmed) {
        return ResolvedAddress {
            url,
            kind: AddressKind::Url,
        };
    }

    if looks_like_host(trimmed) {
        if let Ok(url) = Url::parse(&format!("https://{trimmed}")) {
            if url.has_host() {
                return ResolvedAddress {
                    url: url.to_string(),
                    kind: AddressKind::Url,
                };
            }
        }
    }

    ResolvedAddress {
        url: search_url(trimmed, search_base),
        kind: AddressKind::Search,
    }
}

/// Returns the canonical URL string when `trimmed` is already a complete URL
/// with a web scheme, or `None` otherwise.
fn parse_passthrough(trimmed: &str) -> Option<String> {
    let url = Url::parse(trimmed).ok()?;
    if PASSTHROUGH_SCHEMES.contains(&url.scheme()) {
        Some(url.to_string())
    } else {
        None
    }
}

/// Returns whether `trimmed` plausibly names a host, so it should get a scheme
/// rather than be treated as a search query.
///
/// A host has no whitespace and its authority component is either `localhost`,
/// an IP address, or a dotted name (a `.` with a label on each side).
fn looks_like_host(trimmed: &str) -> bool {
    if trimmed.chars().any(char::is_whitespace) {
        return false;
    }
    let authority = trimmed.split(['/', '?', '#']).next().unwrap_or(trimmed);
    let host = authority.split(':').next().unwrap_or(authority);

    if host == "localhost" {
        return true;
    }
    if host.parse::<IpAddr>().is_ok() {
        return true;
    }
    // A dotted name: a dot with a non-empty label on each side.
    matches!(host.split_once('.'), Some((label, rest)) if !label.is_empty() && !rest.is_empty())
        && !host.ends_with('.')
}

/// Builds a search-engine URL for `query` against `search_base`, or returns the
/// query unchanged if `search_base` is not a valid base URL.
fn search_url(query: &str, search_base: &str) -> String {
    Url::parse_with_params(search_base, [("q", query)])
        .map_or_else(|_| query.to_owned(), |url| url.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resolved(input: &str) -> ResolvedAddress {
        resolve_address(input)
    }

    #[test]
    fn empty_input_is_blank_page() {
        let r = resolved("   ");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "about:blank");
    }

    #[test]
    fn full_url_passes_through() {
        let r = resolved("https://rust-lang.org/learn");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://rust-lang.org/learn");
    }

    #[test]
    fn surrounding_whitespace_is_trimmed() {
        let r = resolved("  https://example.com/  ");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://example.com/");
    }

    #[test]
    fn file_scheme_passes_through() {
        let r = resolved("file:///c:/tmp/x.txt");
        assert_eq!(r.kind, AddressKind::Url);
        assert!(r.url.starts_with("file:///"));
    }

    #[test]
    fn bare_domain_gets_https() {
        let r = resolved("example.com");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://example.com/");
    }

    #[test]
    fn domain_with_path_gets_https() {
        let r = resolved("example.com/docs/index.html");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://example.com/docs/index.html");
    }

    #[test]
    fn localhost_with_port_gets_https_not_scheme() {
        // `Url::parse("localhost:3000")` would read `localhost` as a scheme;
        // the resolver must instead treat it as a host and add https.
        let r = resolved("localhost:3000");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://localhost:3000/");
    }

    #[test]
    fn ip_with_port_gets_https() {
        let r = resolved("127.0.0.1:8080");
        assert_eq!(r.kind, AddressKind::Url);
        assert_eq!(r.url, "https://127.0.0.1:8080/");
    }

    #[test]
    fn multiple_words_are_a_search() {
        let r = resolved("hello world");
        assert_eq!(r.kind, AddressKind::Search);
        assert!(r.url.starts_with("https://duckduckgo.com/?q="));
        assert!(r.url.contains("hello"));
        assert!(r.url.contains("world"));
    }

    #[test]
    fn single_word_is_a_search() {
        let r = resolved("rust");
        assert_eq!(r.kind, AddressKind::Search);
        assert!(r.url.starts_with("https://duckduckgo.com/?q="));
    }

    #[test]
    fn question_phrase_is_a_search_with_encoding() {
        let r = resolved("what is rust?");
        assert_eq!(r.kind, AddressKind::Search);
        // The `?` and spaces must be percent-encoded into the query, not left
        // to start a new query component.
        assert!(!r.url.contains(' '));
        assert_eq!(r.url.matches('?').count(), 1);
    }

    #[test]
    fn custom_search_base_is_honored() {
        let r = resolve_address_with("kittens", "https://www.google.com/search");
        assert_eq!(r.kind, AddressKind::Search);
        assert!(r.url.starts_with("https://www.google.com/search?q=kittens"));
    }

    #[test]
    fn trailing_dot_host_is_a_search() {
        // "foo." is not a plausible host, so it falls through to search.
        let r = resolved("foo.");
        assert_eq!(r.kind, AddressKind::Search);
    }
}
