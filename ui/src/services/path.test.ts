import { describe, expect, it } from "vitest";

import { basename } from "./path";

describe("basename", () => {
  it("returns the final component of a POSIX path", () => {
    expect(basename("/home/user/file.txt")).toBe("file.txt");
  });

  it("returns the final component of a Windows path", () => {
    expect(basename("C:\\Users\\user\\file.txt")).toBe("file.txt");
  });

  it("ignores a trailing separator", () => {
    expect(basename("/home/user/")).toBe("user");
    expect(basename("C:\\Users\\user\\")).toBe("user");
  });

  it("returns a bare name unchanged", () => {
    expect(basename("file.txt")).toBe("file.txt");
  });
});
