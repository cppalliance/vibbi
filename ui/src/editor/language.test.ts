import { describe, expect, it } from "vitest";

import {
  DEFAULT_LANGUAGE,
  detectLanguageId,
  extensionOf,
  languageLabel,
  type LanguageId,
} from "./language";

describe("detectLanguageId", () => {
  it("maps common extensions to their language id", () => {
    const cases: Array<[string, LanguageId]> = [
      ["main.ts", "typescript"],
      ["App.tsx", "typescript"],
      ["script.js", "javascript"],
      ["view.jsx", "javascript"],
      ["module.mjs", "javascript"],
      ["package.json", "json"],
      ["lib.rs", "rust"],
      ["index.html", "html"],
      ["styles.css", "css"],
      ["README.md", "markdown"],
      ["train.py", "python"],
    ];
    for (const [name, expected] of cases) {
      expect(detectLanguageId(name)).toBe(expected);
    }
  });

  it("resolves the extension from a full path, not just a bare name", () => {
    expect(detectLanguageId("ui/src/shell/Shell.tsx")).toBe("typescript");
    expect(detectLanguageId("C:\\Users\\me\\lib.rs")).toBe("rust");
  });

  it("is case-insensitive on the extension", () => {
    expect(detectLanguageId("Notes.MD")).toBe("markdown");
    expect(detectLanguageId("STYLE.CSS")).toBe("css");
  });

  it("falls back to plain text for an unknown extension", () => {
    expect(detectLanguageId("archive.zip")).toBe(DEFAULT_LANGUAGE);
    expect(detectLanguageId("archive.zip")).toBe("plaintext");
  });

  it("falls back to plain text for a name with no extension", () => {
    expect(detectLanguageId("Makefile")).toBe("plaintext");
  });

  it("treats a leading-dot file with no other dot as having no extension", () => {
    expect(detectLanguageId(".gitignore")).toBe("plaintext");
  });
});

describe("extensionOf", () => {
  it("returns the lower-cased extension without the dot", () => {
    expect(extensionOf("a/b/File.TS")).toBe("ts");
  });

  it("returns an empty string when there is no extension", () => {
    expect(extensionOf("Dockerfile")).toBe("");
    expect(extensionOf(".env")).toBe("");
  });
});

describe("languageLabel", () => {
  it("gives a human label for every language id", () => {
    expect(languageLabel("typescript")).toBe("TypeScript");
    expect(languageLabel("plaintext")).toBe("Plain Text");
  });
});
