// Per-language code snippets for autocomplete. A snippet expands a short prefix
// (e.g. `fn`, `log`) into a template with tab-through fields, the same
// convenience VS Code and Cursor offer out of the box. The templates use
// CodeMirror's snippet syntax: `${name}` marks an editable field (fields that
// share a name are linked and edited together) and `${}` is an unnamed field /
// final cursor stop; `\t` is re-indented to the editor's active indentation.
//
// This module is deliberately data-only plus one pure builder, so the snippet
// set is unit-testable without a live editor. `editorView.ts` turns the result
// into a completion source alongside the keyword/word completions.
import { snippetCompletion, type Completion } from "@codemirror/autocomplete";

import type { LanguageId } from "./language";

// One snippet: the prefix shown in the completion list, a short description
// rendered in the detail column, and the expansion template.
interface SnippetSpec {
  readonly label: string;
  readonly detail: string;
  readonly template: string;
}

// The snippet sets, keyed by language. Languages without an entry (json,
// plaintext) simply offer no snippets. Kept small and idiomatic per language;
// this is convenience scaffolding, not an exhaustive library.
const SNIPPETS: Partial<Record<LanguageId, readonly SnippetSpec[]>> = {
  typescript: [
    { label: "log", detail: "console.log", template: "console.log(${})" },
    {
      label: "fn",
      detail: "function",
      template: "function ${name}(${params}) {\n\t${}\n}",
    },
    {
      label: "afn",
      detail: "arrow function",
      template: "const ${name} = (${params}) => {\n\t${}\n}",
    },
    {
      label: "for",
      detail: "for loop",
      template: "for (let ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}",
    },
  ],
  javascript: [
    { label: "log", detail: "console.log", template: "console.log(${})" },
    {
      label: "fn",
      detail: "function",
      template: "function ${name}(${params}) {\n\t${}\n}",
    },
    {
      label: "afn",
      detail: "arrow function",
      template: "const ${name} = (${params}) => {\n\t${}\n}",
    },
    {
      label: "for",
      detail: "for loop",
      template: "for (let ${i} = 0; ${i} < ${n}; ${i}++) {\n\t${}\n}",
    },
  ],
  rust: [
    { label: "fn", detail: "function", template: "fn ${name}(${params}) {\n\t${}\n}" },
    { label: "main", detail: "main function", template: "fn main() {\n\t${}\n}" },
    { label: "pf", detail: "println!", template: 'println!("${}");' },
    {
      label: "test",
      detail: "test function",
      template: "#[test]\nfn ${name}() {\n\t${}\n}",
    },
  ],
  python: [
    { label: "def", detail: "function", template: "def ${name}(${params}):\n\t${}" },
    { label: "class", detail: "class", template: "class ${Name}:\n\t${}" },
    {
      label: "main",
      detail: "main guard",
      template: 'if __name__ == "__main__":\n\t${}',
    },
  ],
  html: [
    { label: "div", detail: "div element", template: "<div>${}</div>" },
    {
      label: "a",
      detail: "anchor element",
      template: '<a href="${href}">${}</a>',
    },
  ],
  css: [
    {
      label: "flex",
      detail: "flex container",
      template: "display: flex;\nalign-items: ${center};\njustify-content: ${center};",
    },
  ],
};

// The snippet completions for `languageId`, ready to feed a completion source.
// Returns an empty array for a language with no snippets. Each completion
// carries the snippet's apply behaviour (field-by-field expansion) built by
// CodeMirror's `snippetCompletion`.
export function languageSnippets(languageId: LanguageId): Completion[] {
  const specs = SNIPPETS[languageId] ?? [];
  return specs.map((spec) =>
    snippetCompletion(spec.template, {
      label: spec.label,
      detail: spec.detail,
      type: "text",
    }),
  );
}
