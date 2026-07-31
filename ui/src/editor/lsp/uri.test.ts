import { describe, expect, it } from "vitest";

import { fileUriToPath, pathToFileUri, workspaceRootFor } from "./uri";

describe("pathToFileUri", () => {
  it("converts a Windows drive path, keeping the drive colon literal", () => {
    expect(pathToFileUri("C:\\Users\\me\\main.rs")).toBe(
      "file:///C:/Users/me/main.rs",
    );
  });

  it("strips the verbatim \\\\?\\ prefix", () => {
    expect(pathToFileUri("\\\\?\\C:\\p\\f.rs")).toBe("file:///C:/p/f.rs");
  });

  it("percent-encodes spaces in path segments", () => {
    expect(pathToFileUri("C:\\a b\\x y.ts")).toBe("file:///C:/a%20b/x%20y.ts");
  });

  it("converts a POSIX absolute path", () => {
    expect(pathToFileUri("/home/u/main.rs")).toBe("file:///home/u/main.rs");
  });
});

describe("fileUriToPath", () => {
  it("round-trips a Windows drive path", () => {
    expect(fileUriToPath("file:///C:/Users/me/main.rs")).toBe(
      "C:\\Users\\me\\main.rs",
    );
    expect(fileUriToPath(pathToFileUri("C:\\a b\\x.ts"))).toBe("C:\\a b\\x.ts");
  });

  it("round-trips a POSIX path and decodes escapes", () => {
    expect(fileUriToPath("file:///home/u/main.rs")).toBe("/home/u/main.rs");
    expect(fileUriToPath("file:///home/a%20b/x.ts")).toBe("/home/a b/x.ts");
  });

  it("returns a non-file URI unchanged", () => {
    expect(fileUriToPath("https://example.com/x")).toBe("https://example.com/x");
  });
});

describe("workspaceRootFor", () => {
  it("returns the root that contains the path", () => {
    expect(
      workspaceRootFor("C:\\proj\\src\\a.rs", ["C:\\proj", "C:\\other"]),
    ).toBe("C:\\proj");
  });

  it("prefers the longest (most nested) matching root", () => {
    expect(
      workspaceRootFor("C:\\proj\\sub\\a.rs", ["C:\\proj", "C:\\proj\\sub"]),
    ).toBe("C:\\proj\\sub");
  });

  it("matches case-insensitively but returns the original root string", () => {
    expect(workspaceRootFor("c:\\Proj\\a.rs", ["C:\\proj"])).toBe("C:\\proj");
  });

  it("does not match a sibling whose name is a string prefix", () => {
    // "C:\\proj-2" must not be treated as containing a file under "C:\\proj".
    expect(workspaceRootFor("C:\\proj\\a.rs", ["C:\\proj-2", "C:\\proj"])).toBe(
      "C:\\proj",
    );
  });

  it("falls back to the first root when none contains the path", () => {
    expect(workspaceRootFor("D:\\elsewhere\\a.rs", ["C:\\proj"])).toBe(
      "C:\\proj",
    );
  });

  it("returns null when there are no roots", () => {
    expect(workspaceRootFor("C:\\proj\\a.rs", [])).toBeNull();
  });
});
