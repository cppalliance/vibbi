// Removes HTML comments (`<!-- ... -->`) from Markdown source before the
// document preview renders it, so a comment stays hidden rather than showing as
// literal text - matching GitHub and other Markdown renderers. This is a pure
// string transform (no DOM), so it is unit testable.
//
// Comments inside fenced code blocks are preserved: there a `<!-- -->` is
// content a reader wants to see (a documented HTML snippet), not a comment on
// the document. The pattern matches a whole fenced block OR a comment; when the
// match is a fenced block it is kept verbatim (so any comment within it
// survives), and only a bare comment is dropped.

const FENCED_BLOCK_OR_COMMENT =
  /(^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n[ \t]{0,3}\2[ \t]*$|$))|<!--[\s\S]*?-->/gm;

// Returns `source` with HTML comments removed, except those inside fenced code
// blocks, which are left untouched.
export function stripHtmlComments(source: string): string {
  return source.replace(FENCED_BLOCK_OR_COMMENT, (match, fencedBlock: string | undefined) =>
    fencedBlock === undefined ? "" : match,
  );
}
