import { describe, expect, it } from "vitest";

import { basename, dirname, joinPath } from "./path";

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

describe("dirname", () => {
  it("returns the parent of a POSIX path", () => {
    expect(dirname("/home/user/file.txt")).toBe("/home/user");
  });

  it("returns the parent of a Windows path, preserving separators", () => {
    expect(dirname("C:\\Users\\user\\file.txt")).toBe("C:\\Users\\user");
  });

  it("ignores a trailing separator", () => {
    expect(dirname("/home/user/sub/")).toBe("/home/user");
  });

  it("returns a bare name unchanged", () => {
    expect(dirname("file.txt")).toBe("file.txt");
  });
});

describe("joinPath", () => {
  it("joins a POSIX directory and a name with a forward slash", () => {
    expect(joinPath("/home/user", "file.txt")).toBe("/home/user/file.txt");
  });

  it("joins a Windows directory with a backslash (so verbatim paths stay valid)", () => {
    expect(joinPath("C:\\work\\proj", "main.rs")).toBe("C:\\work\\proj\\main.rs");
    // A verbatim (\\?\) path must keep backslashes: a "/" there is part of the
    // name, not a separator, and would make the path invalid.
    expect(joinPath("\\\\?\\C:\\work\\vibbi", "x.y")).toBe(
      "\\\\?\\C:\\work\\vibbi\\x.y",
    );
  });

  it("drops a trailing separator on the directory", () => {
    expect(joinPath("/home/user/", "file.txt")).toBe("/home/user/file.txt");
    expect(joinPath("C:\\work\\proj\\", "main.rs")).toBe("C:\\work\\proj\\main.rs");
  });
});
