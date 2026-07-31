import { describe, expect, it } from "vitest";

import { lspLanguageFor } from "./languages";

describe("lspLanguageFor", () => {
  it("maps rust to the rust-analyzer server", () => {
    expect(lspLanguageFor("rust")).toEqual({ server: "rust", languageId: "rust" });
  });

  it("maps typescript and javascript to the shared typescript server", () => {
    expect(lspLanguageFor("typescript")).toEqual({
      server: "typescript",
      languageId: "typescript",
    });
    expect(lspLanguageFor("javascript")).toEqual({
      server: "typescript",
      languageId: "javascript",
    });
  });

  it("returns null for languages with no installed server", () => {
    for (const id of ["json", "html", "css", "markdown", "python", "plaintext"] as const) {
      expect(lspLanguageFor(id)).toBeNull();
    }
  });
});
