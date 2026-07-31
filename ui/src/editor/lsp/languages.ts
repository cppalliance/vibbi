// Maps the editor's language ids to the language server that handles them. Pure
// and CodeMirror-free so the mapping is unit testable and shared by the client
// setup. Only languages with an installed server are mapped; everything else
// returns null (no LSP), so opening, say, a Markdown file starts no server.
import type { LanguageId } from "../language";

// The backend server key, passed to `lsp_start` as its `language` argument (the
// Rust side resolves it to a program). TypeScript and JavaScript share the one
// `typescript-language-server`, so both map to the `"typescript"` server.
export type LspServerKey = "rust" | "typescript";

// A language's LSP wiring: which backend `server` to start, and the LSP
// `languageId` string to tag the document with (what the server expects in
// `textDocument/didOpen`, which is not always equal to our own id).
export interface LspLanguage {
  readonly server: LspServerKey;
  readonly languageId: string;
}

// Returns the LSP wiring for `id`, or null when no server handles that language.
export function lspLanguageFor(id: LanguageId): LspLanguage | null {
  switch (id) {
    case "rust":
      return { server: "rust", languageId: "rust" };
    case "typescript":
      return { server: "typescript", languageId: "typescript" };
    case "javascript":
      return { server: "typescript", languageId: "javascript" };
    case "json":
    case "html":
    case "css":
    case "markdown":
    case "python":
    case "plaintext":
      return null;
  }
}
