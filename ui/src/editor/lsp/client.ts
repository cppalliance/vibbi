// The LSP client wiring: bridges CodeMirror's `@codemirror/lsp-client` to the
// backend language-server commands, and hands editors the extension that
// connects a document to its server. One client (and one backend server) is
// created per language on first use and kept alive for the session, matching how
// an editor keeps a language server warm rather than restarting it per file.
//
// This is the one LSP module that touches IPC; the URI/language mapping it uses
// stays in pure, unit-tested siblings. A failure to start a server is logged and
// swallowed so a missing or crashing server never breaks opening a file - the
// editor simply has no LSP features for it.
import {
  LSPClient,
  languageServerExtensions,
  type Transport,
} from "@codemirror/lsp-client";
import type { Extension } from "@codemirror/state";
import type { UnlistenFn } from "@tauri-apps/api/event";

import { commands, events } from "../../bindings";
import { roots } from "../../services/fs";
import type { EditorDocument } from "../documents";
import {
  normalizePublishDiagnostics,
  setFileDiagnostics,
} from "./diagnostics";
import { lspLanguageFor, type LspServerKey } from "./languages";
import { normalizeDocumentSymbols, type OutlineSymbol } from "./outline";
import { pathToFileUri, workspaceRootFor } from "./uri";

// Bridges one CodeMirror LSP client to one backend server. The client speaks in
// bare JSON-RPC message strings; this forwards each outgoing message to the
// server's stdin via `lsp_send` and delivers the server's messages (filtered to
// this server's id) to the client's handlers.
//
// The backend `lsp_start` is async, so the server id is not known when the
// client immediately sends its `initialize` request. Sends are chained onto a
// single promise that first awaits the server id (`ready`), so they reach the
// server in call order despite each invoke being independently async - ordering
// matters, since LSP requires `initialize` before anything else. The
// `lsp://message` listener is registered before the server starts so no early
// notification is missed.
class BackendTransport implements Transport {
  private id: number | null = null;
  private readonly handlers = new Set<(value: string) => void>();
  private unlisten: UnlistenFn | null = null;
  private disposed = false;
  // Resolves with the server id once started (rejects if start fails or the
  // transport is disposed first). Every send awaits it before writing.
  private readonly ready: Promise<number>;
  private resolveReady!: (id: number) => void;
  private rejectReady!: (reason: unknown) => void;
  // The tail of the ordered send chain; each send appends to it.
  private sendChain: Promise<void> = Promise.resolve();

  constructor(server: LspServerKey, rootPath: string) {
    this.ready = new Promise<number>((resolve, reject) => {
      this.resolveReady = resolve;
      this.rejectReady = reject;
    });
    // A rejected `ready` that no send happens to await must not surface as an
    // unhandled rejection; the sends that do await it still see the rejection.
    this.ready.catch(() => {});
    void this.start(server, rootPath);
  }

  private async start(server: LspServerKey, rootPath: string): Promise<void> {
    const unlisten = await events.lspMessage.listen((event) => {
      if (this.id !== null && event.payload.id === this.id) {
        for (const handler of this.handlers) {
          handler(event.payload.message);
        }
      }
    });
    // The client may have been disconnected while we awaited the listener.
    if (this.disposed) {
      unlisten();
      return;
    }
    this.unlisten = unlisten;
    try {
      const id = await commands.lspStart(server, rootPath);
      if (this.disposed) {
        void commands.lspStop(id).catch(() => {});
        return;
      }
      this.id = id;
      this.resolveReady(id);
    } catch (error) {
      console.error(`vibbi: failed to start ${server} language server`, error);
      this.rejectReady(error);
    }
  }

  send(message: string): void {
    // Append to the chain so writes reach the server strictly in call order,
    // after the server id is known. A failure is logged, not left to float.
    this.sendChain = this.sendChain
      .then(async () => {
        const id = await this.ready;
        await commands.lspSend(id, message);
      })
      .catch((error: unknown) => {
        console.error("vibbi: failed to send LSP message", error);
      });
  }

  subscribe(handler: (value: string) => void): void {
    this.handlers.add(handler);
  }

  unsubscribe(handler: (value: string) => void): void {
    this.handlers.delete(handler);
  }

  // Disconnects the listener and stops the backend server. Not called per file
  // (servers stay warm for the session); reserved for a full teardown.
  dispose(): void {
    this.disposed = true;
    this.unlisten?.();
    this.unlisten = null;
    if (this.id !== null) {
      void commands.lspStop(this.id).catch(() => {});
      this.id = null;
    }
    // Unblock any queued sends so they reject-and-log rather than hang forever.
    this.rejectReady(new Error("LSP transport disposed"));
  }
}

// One LSP client per backend server, created lazily and reused for the session.
const clients = new Map<LspServerKey, LSPClient>();

// Returns the client for `server`, creating and connecting it (which starts the
// backend server) on first use. The client's root URI is fixed at creation to
// the first file's workspace root; single-root workspaces (the common case) are
// unaffected, and a multi-root setup still gets working LSP rooted at one root.
function ensureClient(server: LspServerKey, rootPath: string): LSPClient {
  const existing = clients.get(server);
  if (existing) {
    return existing;
  }
  const client = new LSPClient({
    rootUri: pathToFileUri(rootPath),
    // The bundle brings server-backed completion, hover, signature help,
    // diagnostics, and the format/rename/jump/find-references keymaps.
    extensions: languageServerExtensions(),
    // Capture published diagnostics for the Problems panel. Returning false lets
    // the bundle's own diagnostics handler still run, so the editor squiggles are
    // unaffected - this only aggregates.
    notificationHandlers: {
      "textDocument/publishDiagnostics": (_client, params: unknown): boolean => {
        const parsed = normalizePublishDiagnostics(params);
        if (parsed) {
          setFileDiagnostics(parsed);
        }
        return false;
      },
    },
  });
  client.connect(new BackendTransport(server, rootPath));
  clients.set(server, client);
  return client;
}

// Returns the CodeMirror extension that connects `doc` to its language server,
// or null when the document has no file path, no server is configured for its
// language, or no workspace root is known. Starts the language's server on first
// use. The returned plugin drives `textDocument/didOpen`/`didClose` from the
// editor's own lifecycle, so no explicit open/close bookkeeping is needed here.
export function editorLspExtension(doc: EditorDocument): Extension | null {
  if (!doc.path) {
    return null;
  }
  const language = lspLanguageFor(doc.languageId);
  if (!language) {
    return null;
  }
  const rootPath = workspaceRootFor(
    doc.path,
    roots().map((root) => root.path),
  );
  if (!rootPath) {
    return null;
  }
  const client = ensureClient(language.server, rootPath);
  return client.plugin(pathToFileUri(doc.path), language.languageId);
}

// Requests the document symbols for `doc` from its language server and returns
// them as an outline tree, or an empty tree when the document has no server, is
// not file-backed, or the server has no symbols. The client must already exist
// (the editor for `doc` created it); this waits for it to finish initializing
// before asking. Any failure (an unsupported server, a timeout) resolves to an
// empty tree rather than rejecting, so the Outline view degrades quietly.
export async function documentSymbols(doc: EditorDocument): Promise<OutlineSymbol[]> {
  if (!doc.path) {
    return [];
  }
  const language = lspLanguageFor(doc.languageId);
  if (!language) {
    return [];
  }
  const client = clients.get(language.server);
  if (!client) {
    return [];
  }
  try {
    await client.initializing;
    const result = await client.request<{ textDocument: { uri: string } }, unknown>(
      "textDocument/documentSymbol",
      { textDocument: { uri: pathToFileUri(doc.path) } },
    );
    return normalizeDocumentSymbols(result);
  } catch (error) {
    console.warn("vibbi: documentSymbol request failed", error);
    return [];
  }
}
