// Autocomplete scaffolding: a basic completion source that offers the current
// language's keywords plus the words already present in the document. This is a
// placeholder for real language intelligence, which arrives over the LSP client
// in a later milestone; it exists now so the completion UI, keybindings, and
// theme are wired and exercised end to end.
import type { CompletionContext, CompletionResult } from "@codemirror/autocomplete";

import type { LanguageId } from "./language";
import { LANGUAGE_KEYWORDS } from "./languageSupport";

// Matches the identifier-like token immediately before the cursor.
const WORD = /[\w$]+/;

// Collects the distinct identifier-like words in `text`, so completion can
// suggest terms the author has already used. Bounded by the document itself; no
// index is kept, matching the "scaffolding" intent.
function documentWords(text: string): string[] {
  const seen = new Set<string>();
  for (const match of text.matchAll(/[A-Za-z_$][\w$]*/g)) {
    if (match[0].length > 1) {
      seen.add(match[0]);
    }
  }
  return [...seen];
}

// Builds a completion source for `languageId`. On each request it offers the
// language keywords and the document's own words, filtered by CodeMirror to the
// token under the cursor. Returns null when there is no word to complete and
// completion was not explicitly requested, so it stays quiet while typing
// whitespace.
export function keywordCompletions(
  languageId: LanguageId,
): (context: CompletionContext) => CompletionResult | null {
  const keywords = LANGUAGE_KEYWORDS[languageId];
  return (context: CompletionContext): CompletionResult | null => {
    const token = context.matchBefore(WORD);
    if (!token && !context.explicit) {
      return null;
    }
    const from = token ? token.from : context.pos;

    const options = new Map<string, { label: string; type: string }>();
    for (const keyword of keywords) {
      options.set(keyword, { label: keyword, type: "keyword" });
    }
    for (const word of documentWords(context.state.doc.toString())) {
      if (!options.has(word)) {
        options.set(word, { label: word, type: "text" });
      }
    }

    return {
      from,
      options: [...options.values()],
      validFor: WORD,
    };
  };
}
