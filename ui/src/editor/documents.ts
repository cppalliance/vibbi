// The open-document model: a pure, in-memory registry of the documents the
// editor has open, independent of CodeMirror and Dockview. Opening a document
// mints a unique id and records its metadata and content; a Dockview editor
// tab and a CodeMirror view are then bound to that id elsewhere. Keeping this
// free of the DOM makes the model (id uniqueness, active-document tracking,
// close semantics) unit testable without a browser, and gives the editor one
// source of truth for "what is open" that survives view teardown.
//
// Filesystem open/save is a later milestone; every document here is either an
// in-memory untitled buffer or a built-in sample, so `path` is optional and
// content lives only in memory.
import { DEFAULT_LANGUAGE, detectLanguageId, type LanguageId } from "./language";

// One open document. `id` is the stable handle a tab and a CodeMirror view key
// off; `content` is the current in-memory text. `path` is present only once a
// document is backed by a file (a later milestone); until then it is undefined
// and the document is "untitled".
export interface EditorDocument {
  readonly id: string;
  readonly title: string;
  readonly path?: string;
  readonly languageId: LanguageId;
  content: string;
}

// What a caller supplies to open a document. Everything is optional: with no
// input the store creates an empty untitled buffer and infers a title. When a
// `path` is given and `languageId` is not, the language is detected from it.
export interface OpenDocumentInput {
  readonly title?: string;
  readonly path?: string;
  readonly content?: string;
  readonly languageId?: LanguageId;
}

// An in-memory registry of open documents keyed by a minted id, tracking
// insertion order and which document is active. Not reactive and not tied to
// any view, so it can be driven and asserted on in isolation.
export class DocumentStore {
  private readonly docs = new Map<string, EditorDocument>();
  private readonly order: string[] = [];
  private activeDocId: string | null = null;
  private idSeq = 0;
  private untitledSeq = 0;

  // Opens a document from `input`, minting a unique id and making it active.
  // A missing title becomes "Untitled-N"; a missing language is detected from
  // the path when present, else defaults to plain text.
  open(input: OpenDocumentInput = {}): EditorDocument {
    const id = `doc-${++this.idSeq}`;
    const languageId =
      input.languageId ??
      (input.path ? detectLanguageId(input.path) : DEFAULT_LANGUAGE);
    const title = input.title ?? this.nextUntitledTitle();
    const doc: EditorDocument = {
      id,
      title,
      path: input.path,
      languageId,
      content: input.content ?? "",
    };
    this.docs.set(id, doc);
    this.order.push(id);
    this.activeDocId = id;
    return doc;
  }

  // Looks up an open document by id, or undefined when none is open with it.
  get(id: string): EditorDocument | undefined {
    return this.docs.get(id);
  }

  // Whether a document with `id` is open.
  has(id: string): boolean {
    return this.docs.has(id);
  }

  // Every open document, in the order it was opened.
  all(): EditorDocument[] {
    return this.order.map((id) => this.docs.get(id)!);
  }

  // How many documents are open.
  get size(): number {
    return this.docs.size;
  }

  // Closes the document with `id`, returning whether one was removed. When the
  // active document is closed, the most recently opened survivor becomes active
  // (or none, when the last document closes).
  close(id: string): boolean {
    if (!this.docs.delete(id)) {
      return false;
    }
    const at = this.order.indexOf(id);
    if (at >= 0) {
      this.order.splice(at, 1);
    }
    if (this.activeDocId === id) {
      this.activeDocId = this.order.at(-1) ?? null;
    }
    return true;
  }

  // The active document, or undefined when nothing is open.
  active(): EditorDocument | undefined {
    return this.activeDocId ? this.docs.get(this.activeDocId) : undefined;
  }

  // The active document's id, or null when nothing is open.
  get activeId(): string | null {
    return this.activeDocId;
  }

  // Makes `id` the active document. Returns whether the document exists; an
  // unknown id leaves the active document unchanged.
  setActive(id: string): boolean {
    if (!this.docs.has(id)) {
      return false;
    }
    this.activeDocId = id;
    return true;
  }

  // Replaces the in-memory content of a document. Returns whether it existed.
  // Used to keep the model in step with edits made in a CodeMirror view.
  updateContent(id: string, content: string): boolean {
    const doc = this.docs.get(id);
    if (!doc) {
      return false;
    }
    doc.content = content;
    return true;
  }

  private nextUntitledTitle(): string {
    return `Untitled-${++this.untitledSeq}`;
  }
}
