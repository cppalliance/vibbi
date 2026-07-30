import { describe, expect, it } from "vitest";

import { isExternalUrl } from "./links";

describe("isExternalUrl", () => {
  it("treats http and https URLs as external", () => {
    expect(isExternalUrl("http://example.com")).toBe(true);
    expect(isExternalUrl("https://example.com/path?q=1#frag")).toBe(true);
  });

  it("treats mailto as external", () => {
    expect(isExternalUrl("mailto:someone@example.com")).toBe(true);
  });

  it("is case-insensitive on the scheme", () => {
    expect(isExternalUrl("HTTPS://Example.com")).toBe(true);
  });

  it("tolerates leading whitespace", () => {
    expect(isExternalUrl("  https://example.com")).toBe(true);
  });

  it("does not treat relative or anchor links as external", () => {
    expect(isExternalUrl("/docs/page")).toBe(false);
    expect(isExternalUrl("#section")).toBe(false);
    expect(isExternalUrl("?query=1")).toBe(false);
    expect(isExternalUrl("relative/path")).toBe(false);
  });

  it("does not treat protocol-relative URLs as external", () => {
    expect(isExternalUrl("//example.com")).toBe(false);
  });

  it("rejects dangerous and unknown schemes", () => {
    expect(isExternalUrl("javascript:alert(1)")).toBe(false);
    expect(isExternalUrl("data:text/html,<script>")).toBe(false);
    expect(isExternalUrl("file:///etc/passwd")).toBe(false);
    expect(isExternalUrl("tel:+15551234567")).toBe(false);
  });

  it("does not let a control character smuggle a scheme past the test", () => {
    expect(isExternalUrl("java\tscript:alert(1)")).toBe(false);
  });

  it("is false for an empty string", () => {
    expect(isExternalUrl("")).toBe(false);
  });
});
