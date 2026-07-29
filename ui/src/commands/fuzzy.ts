// Pure fuzzy subsequence matching used by the command palette and quick pick.
// A query matches a target when its characters appear in order (not necessarily
// contiguous). Matches are scored so tighter, earlier, word-boundary hits rank
// above scattered ones; the score never leaks outside this module's ordering.
//
// This file is deliberately free of any Solid or DOM dependency so it can be
// unit tested in isolation and reused by any consumer that needs ranking.

// The outcome of matching one query against one target string.
export interface FuzzyMatch {
  // True when every query character was found in order.
  readonly matched: boolean;
  // Higher is a better match. Zero for an empty query, meaning "keep as-is".
  readonly score: number;
  // Indices into the target of each matched character, for optional highlighting.
  readonly positions: readonly number[];
}

const NO_MATCH: FuzzyMatch = { matched: false, score: 0, positions: [] };

// Returns whether a character sits at a word boundary in `target` at `index`
// (start of string, or preceded by a separator / a lower-to-upper transition).
function isBoundary(target: string, index: number): boolean {
  if (index === 0) {
    return true;
  }
  const prev = target[index - 1] ?? "";
  const curr = target[index] ?? "";
  if (prev === " " || prev === "-" || prev === "_" || prev === "/" || prev === ".") {
    return true;
  }
  return prev === prev.toLowerCase() && curr !== curr.toLowerCase();
}

// Matches `query` against `target`, case-insensitively. An empty query always
// matches with a zero score; a non-empty query matches only if it is a
// subsequence of the target. Later characters that land contiguously or on a
// word boundary earn bonus score.
export function fuzzyMatch(query: string, target: string): FuzzyMatch {
  if (query.length === 0) {
    return { matched: true, score: 0, positions: [] };
  }
  if (target.length === 0) {
    return NO_MATCH;
  }

  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const positions: number[] = [];

  let score = 0;
  let qi = 0;
  let prevIndex = -1;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] !== q[qi]) {
      continue;
    }
    positions.push(ti);

    // Base point for a matched character.
    score += 1;
    // Contiguous run bonus: adjacent to the previous match.
    if (prevIndex >= 0 && ti === prevIndex + 1) {
      score += 5;
    }
    // Word-boundary bonus: matched at the start of a word.
    if (isBoundary(target, ti)) {
      score += 8;
    }
    // Leading bonus: matched at the very start of the target.
    if (ti === 0) {
      score += 2;
    }

    prevIndex = ti;
    qi++;
  }

  if (qi < q.length) {
    return NO_MATCH;
  }

  // Prefer shorter targets when scores otherwise tie, so an exact short label
  // beats the same query buried in a long one.
  score -= Math.floor(target.length / 100);

  return { matched: true, score, positions };
}

// Filters and ranks `items` by fuzzy-matching `query` against a projected key.
// An empty (or whitespace-only) query returns the input order unchanged. Ties
// on score fall back to the item's original index, so ordering is stable.
export function fuzzyFilter<T>(
  items: readonly T[],
  query: string,
  key: (item: T) => string,
): T[] {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    return items.slice();
  }

  const scored: Array<{ item: T; score: number; index: number }> = [];
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    const result = fuzzyMatch(trimmed, key(item));
    if (result.matched) {
      scored.push({ item, score: result.score, index });
    }
  }

  scored.sort((a, b) => (b.score - a.score) || (a.index - b.index));
  return scored.map((s) => s.item);
}
