//! A linear navigation history for one embedded browser.
//!
//! [`History`] is the pure state reducer behind the address bar's back and
//! forward buttons: a list of visited URLs and a cursor into it. The backend
//! records each address-bar navigation, moves the cursor on back and forward,
//! and reads [`History::can_go_back`] and [`History::can_go_forward`] to drive
//! the buttons' enabled state.
//!
//! It models the navigations the app initiates, which is what the buttons act
//! on; in-page link clicks the app cannot see are not tracked here, so the
//! precise, page-accurate history is left to the later CDP-driven control API.

/// A linear back/forward history of visited URLs with a current cursor.
///
/// Never empty: it is constructed with an initial entry and always has a
/// current URL. Navigating forward from the middle discards the entries after
/// the cursor, matching how a browser's forward stack is truncated on a new
/// navigation.
#[derive(Debug, Clone)]
pub struct History {
    entries: Vec<String>,
    index: usize,
}

impl History {
    /// Creates a history whose only entry is `initial`, with the cursor on it.
    #[must_use]
    pub fn new(initial: impl Into<String>) -> Self {
        Self {
            entries: vec![initial.into()],
            index: 0,
        }
    }

    /// Returns the URL at the cursor.
    #[must_use]
    pub fn current(&self) -> &str {
        // The cursor is an invariant in-bounds index and the vec is non-empty.
        &self.entries[self.index]
    }

    /// Records a navigation to `url`.
    ///
    /// Navigating to the current URL is a no-op (a reload, not a new entry).
    /// Otherwise any forward entries are discarded and `url` becomes the new
    /// current entry.
    pub fn navigate(&mut self, url: impl Into<String>) {
        let url = url.into();
        if url == self.entries[self.index] {
            return;
        }
        self.entries.truncate(self.index + 1);
        self.entries.push(url);
        self.index = self.entries.len() - 1;
    }

    /// Returns whether there is an entry before the cursor.
    #[must_use]
    pub fn can_go_back(&self) -> bool {
        self.index > 0
    }

    /// Returns whether there is an entry after the cursor.
    #[must_use]
    pub fn can_go_forward(&self) -> bool {
        self.index + 1 < self.entries.len()
    }

    /// Moves the cursor back one entry and returns the new current URL, or
    /// `None` when already at the first entry.
    pub fn back(&mut self) -> Option<&str> {
        if !self.can_go_back() {
            return None;
        }
        self.index -= 1;
        Some(&self.entries[self.index])
    }

    /// Moves the cursor forward one entry and returns the new current URL, or
    /// `None` when already at the last entry.
    pub fn forward(&mut self) -> Option<&str> {
        if !self.can_go_forward() {
            return None;
        }
        self.index += 1;
        Some(&self.entries[self.index])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn new_history_has_no_neighbors() {
        let h = History::new("https://a.test/");
        assert_eq!(h.current(), "https://a.test/");
        assert!(!h.can_go_back());
        assert!(!h.can_go_forward());
    }

    #[test]
    fn navigating_builds_a_back_stack() {
        let mut h = History::new("https://a.test/");
        h.navigate("https://b.test/");
        h.navigate("https://c.test/");
        assert_eq!(h.current(), "https://c.test/");
        assert!(h.can_go_back());
        assert!(!h.can_go_forward());
    }

    #[test]
    fn back_and_forward_walk_the_stack() {
        let mut h = History::new("https://a.test/");
        h.navigate("https://b.test/");
        h.navigate("https://c.test/");

        assert_eq!(h.back(), Some("https://b.test/"));
        assert!(h.can_go_back());
        assert!(h.can_go_forward());

        assert_eq!(h.back(), Some("https://a.test/"));
        assert!(!h.can_go_back());
        assert!(h.can_go_forward());

        assert_eq!(h.forward(), Some("https://b.test/"));
        assert_eq!(h.current(), "https://b.test/");
    }

    #[test]
    fn back_at_start_returns_none() {
        let mut h = History::new("https://a.test/");
        assert_eq!(h.back(), None);
        assert_eq!(h.current(), "https://a.test/");
    }

    #[test]
    fn forward_at_end_returns_none() {
        let mut h = History::new("https://a.test/");
        h.navigate("https://b.test/");
        assert_eq!(h.forward(), None);
        assert_eq!(h.current(), "https://b.test/");
    }

    #[test]
    fn navigating_after_back_truncates_forward() {
        let mut h = History::new("https://a.test/");
        h.navigate("https://b.test/");
        h.navigate("https://c.test/");
        h.back();
        h.navigate("https://d.test/");
        assert_eq!(h.current(), "https://d.test/");
        assert!(h.can_go_back());
        assert!(!h.can_go_forward());
        // The forward entry (c) is gone; going back reaches b, then a.
        assert_eq!(h.back(), Some("https://b.test/"));
        assert_eq!(h.back(), Some("https://a.test/"));
    }

    #[test]
    fn navigating_to_current_is_a_noop() {
        let mut h = History::new("https://a.test/");
        h.navigate("https://a.test/");
        assert!(!h.can_go_back());
        assert!(!h.can_go_forward());
    }
}
