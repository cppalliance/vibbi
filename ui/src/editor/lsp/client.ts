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
import { lspLanguageFor, type LspServerKey } from "./languages";
import { pathToFileUri, workspaceRootFor } from "./uri";

// Bridges one CodeMirror LSP client to one backend server. The client speaks in
// bare JSON-RPC message strings; this forwards each outgoing message to the
// server's stdin via `lsp_send` and delivers the server's messages (filtered to
// this server's id) to the client's handlers.
//
// The backend `lsp_start` is async, so the server id is not known when the
// client immediately sends its `initialize` request: messages are queued until
// the id arrives, then flushed. The `lsp://message` listener is registered
// before the server starts so no early notification is missed.
class BackendTransport implements Transport {
  private id: number | null = null;
  private readonly outbox: string[] = [];
  private readonly handlers = new Set<(value: string) => void>();
  private unlisten: UnlistenFn | null = null;
  private disposed = false;

  constructor(server: LspServerKey, rootPath: string) {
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
        void commands.lspStop(id);
        return;
      }
      this.id = id;
      // Flush anything the client queued before the server id was known.
      for (const message of this.outbox) {
        void commands.lspSend(id, message);
      }
      this.outbox.length = 0;
    } catch (error) {
      console.error(`vibbi: failed to start ${server} language server`, error);
    }
  }

  send(message: string): void {
    if (this.id !== null) {
      void commands.lspSend(this.id, message);
    } else {
      this.outbox.push(message);
    }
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
      void commands.lspStop(this.id);
      this.id = null;
    }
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
