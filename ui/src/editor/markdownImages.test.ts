import { describe, expect, it } from "vitest";

import { resolveImageSrc } from "./markdownImages";

describe("resolveImageSrc", () => {
  it("leaves remote and inline sources untouched (returns null)", () => {
    for (const src of [
      "https://img.shields.io/badge.svg",
      "http://example.com/a.png",
      "//cdn.example.com/a.png",
      "data:image/png;base64,AAAA",
      "file:///C:/a.png",
    ]) {
      expect(resolveImageSrc("C:\\p\\doc.md", src)).toBeNull();
    }
  });

  it("resolves a relative source against the file's directory", () => {
    expect(resolveImageSrc("C:\\proj\\docs\\readme.md", "images/logo.png")).toBe(
      "C:\\proj\\docs\\images\\logo.png",
    );
  });

  it("decodes percent-encoded spaces in a relative source", () => {
    expect(resolveImageSrc("C:\\proj\\a.md", "my%20image.png")).toBe(
      "C:\\proj\\my image.png",
    );
  });

  it("uses a POSIX relative source under a POSIX file path", () => {
    expect(resolveImageSrc("/home/u/doc.md", "pics/a.png")).toBe(
      "/home/u/pics/a.png",
    );
  });

  it("returns an absolute local path as-is", () => {
    expect(resolveImageSrc("C:\\p\\doc.md", "D:\\assets\\a.png")).toBe(
      "D:\\assets\\a.png",
    );
    expect(resolveImageSrc("/home/u/doc.md", "/var/img/a.png")).toBe(
      "/var/img/a.png",
    );
  });

  it("cannot resolve a relative source without a file path", () => {
    expect(resolveImageSrc(undefined, "images/a.png")).toBeNull();
  });

  it("returns null for an empty source", () => {
    expect(resolveImageSrc("C:\\p\\doc.md", "   ")).toBeNull();
  });

  it("treats a leading-backslash source as an absolute path", () => {
    expect(resolveImageSrc("C:\\p\\doc.md", "\\shared\\a.png")).toBe(
      "\\shared\\a.png",
    );
  });

  it("falls back to the raw text when the source is not valid percent-encoding", () => {
    // A lone `%` not followed by two hex digits makes decodeURI throw; the raw
    // source is then used as the relative path rather than crashing.
    expect(resolveImageSrc("C:\\p\\doc.md", "bad%zz.png")).toBe(
      "C:\\p\\bad%zz.png",
    );
  });
});
