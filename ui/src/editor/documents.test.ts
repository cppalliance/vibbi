import { describe, expect, it } from "vitest";

import { DocumentStore } from "./documents";

describe("DocumentStore.open", () => {
  it("creates a document and makes it active", () => {
    const store = new DocumentStore();
    const doc = store.open({ title: "hello.ts", content: "const x = 1;" });
    expect(store.get(doc.id)).toBe(doc);
    expect(store.has(doc.id)).toBe(true);
    expect(store.size).toBe(1);
    expect(store.activeId).toBe(doc.id);
    expect(store.active()).toBe(doc);
    expect(doc.content).toBe("const x = 1;");
  });

  it("mints a unique id for every opened document", () => {
    const store = new DocumentStore();
    const ids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      ids.add(store.open().id);
    }
    expect(ids.size).toBe(100);
  });

  it("names untitled documents sequentially", () => {
    const store = new DocumentStore();
    expect(store.open().title).toBe("Untitled-1");
    expect(store.open().title).toBe("Untitled-2");
  });

  it("detects the language from a path when none is given", () => {
    const store = new DocumentStore();
    expect(store.open({ path: "src/lib.rs" }).languageId).toBe("rust");
    expect(store.open({ path: "a.unknownext" }).languageId).toBe("plaintext");
  });

  it("honours an explicit language over the path", () => {
    const store = new DocumentStore();
    const doc = store.open({ path: "notes.txt", languageId: "markdown" });
    expect(doc.languageId).toBe("markdown");
  });

  it("defaults an untitled document to plain text", () => {
    const store = new DocumentStore();
    expect(store.open().languageId).toBe("plaintext");
  });
});

describe("DocumentStore.all", () => {
  it("returns open documents in the order they were opened", () => {
    const store = new DocumentStore();
    const a = store.open({ title: "a" });
    const b = store.open({ title: "b" });
    const c = store.open({ title: "c" });
    expect(store.all().map((d) => d.id)).toEqual([a.id, b.id, c.id]);
  });
});

describe("DocumentStore.close", () => {
  it("removes a document and reports success", () => {
    const store = new DocumentStore();
    const doc = store.open();
    expect(store.close(doc.id)).toBe(true);
    expect(store.has(doc.id)).toBe(false);
    expect(store.size).toBe(0);
  });

  it("returns false when closing an unknown id", () => {
    const store = new DocumentStore();
    expect(store.close("doc-999")).toBe(false);
  });

  it("clears the active document when the last one closes", () => {
    const store = new DocumentStore();
    const doc = store.open();
    store.close(doc.id);
    expect(store.activeId).toBeNull();
    expect(store.active()).toBeUndefined();
  });

  it("promotes the most recent survivor when the active document closes", () => {
    const store = new DocumentStore();
    const a = store.open({ title: "a" });
    const b = store.open({ title: "b" });
    const c = store.open({ title: "c" });
    expect(store.activeId).toBe(c.id);
    store.close(c.id);
    expect(store.activeId).toBe(b.id);
    store.close(b.id);
    expect(store.activeId).toBe(a.id);
  });

  it("leaves the active document unchanged when a background one closes", () => {
    const store = new DocumentStore();
    const a = store.open({ title: "a" });
    const b = store.open({ title: "b" });
    expect(store.activeId).toBe(b.id);
    store.close(a.id);
    expect(store.activeId).toBe(b.id);
  });
});

describe("DocumentStore.setActive", () => {
  it("activates an existing document", () => {
    const store = new DocumentStore();
    const a = store.open({ title: "a" });
    store.open({ title: "b" });
    expect(store.setActive(a.id)).toBe(true);
    expect(store.activeId).toBe(a.id);
  });

  it("ignores an unknown id and keeps the current active document", () => {
    const store = new DocumentStore();
    const a = store.open({ title: "a" });
    expect(store.setActive("doc-999")).toBe(false);
    expect(store.activeId).toBe(a.id);
  });
});

describe("DocumentStore.updateContent", () => {
  it("replaces content for an open document", () => {
    const store = new DocumentStore();
    const doc = store.open({ content: "old" });
    expect(store.updateContent(doc.id, "new")).toBe(true);
    expect(store.get(doc.id)?.content).toBe("new");
  });

  it("returns false for an unknown id", () => {
    const store = new DocumentStore();
    expect(store.updateContent("doc-999", "x")).toBe(false);
  });
});

describe("DocumentStore.findByPath", () => {
  it("finds an open file-backed document by its path", () => {
    const store = new DocumentStore();
    const doc = store.open({ path: "C:/proj/src/lib.rs", content: "fn main() {}" });
    expect(store.findByPath("C:/proj/src/lib.rs")).toBe(doc);
  });

  it("returns undefined when no open document has the path", () => {
    const store = new DocumentStore();
    store.open({ content: "untitled buffer" });
    expect(store.findByPath("C:/proj/missing.rs")).toBeUndefined();
  });
});

describe("DocumentStore dirty tracking", () => {
  it("is not dirty immediately after opening", () => {
    const store = new DocumentStore();
    const doc = store.open({ path: "a.txt", content: "hello" });
    expect(store.isDirty(doc.id)).toBe(false);
  });

  it("becomes dirty when content diverges from the saved baseline", () => {
    const store = new DocumentStore();
    const doc = store.open({ path: "a.txt", content: "hello" });
    store.updateContent(doc.id, "hello world");
    expect(store.isDirty(doc.id)).toBe(true);
  });

  it("clears dirty state on markSaved", () => {
    const store = new DocumentStore();
    const doc = store.open({ path: "a.txt", content: "hello" });
    store.updateContent(doc.id, "changed");
    expect(store.isDirty(doc.id)).toBe(true);
    expect(store.markSaved(doc.id)).toBe(true);
    expect(store.isDirty(doc.id)).toBe(false);
  });

  it("is not dirty when content is edited back to the saved baseline", () => {
    const store = new DocumentStore();
    const doc = store.open({ content: "x" });
    store.updateContent(doc.id, "y");
    store.updateContent(doc.id, "x");
    expect(store.isDirty(doc.id)).toBe(false);
  });

  it("reports an unknown id as not dirty and markSaved as false", () => {
    const store = new DocumentStore();
    expect(store.isDirty("doc-999")).toBe(false);
    expect(store.markSaved("doc-999")).toBe(false);
  });
});
