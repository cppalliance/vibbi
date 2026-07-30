import { describe, expect, it } from "vitest";

import {
  DEFAULT_FILE_ICON,
  DEFAULT_FOLDER_ICON,
  DEFAULT_FOLDER_OPEN_ICON,
  iconForEntry,
} from "./icons";

// These assertions pin the material-icon-theme mapping the tree relies on. They
// exercise the pure `iconForEntry` with no DOM: if the manifest wiring or the
// resolution precedence regresses, the expected icon ids stop matching and the
// suite fails.
describe("iconForEntry", () => {
  it("maps common file extensions to their material icons", () => {
    expect(iconForEntry("app.ts", false, false)).toBe("typescript");
    expect(iconForEntry("main.rs", false, false)).toBe("rust");
    expect(iconForEntry("data.json", false, false)).toBe("json");
    expect(iconForEntry("notes.md", false, false)).toBe("markdown");
  });

  it("resolves the extension from a full path, case-insensitively", () => {
    expect(iconForEntry("/workspace/src/Main.RS", false, false)).toBe("rust");
    expect(iconForEntry("C:\\proj\\ui\\App.TSX", false, false)).toBe("react_ts");
  });

  it("prefers an exact file name over its bare extension", () => {
    // package.json is a named file (nodejs), not just a .json file.
    expect(iconForEntry("package.json", false, false)).toBe("nodejs");
    expect(iconForEntry("data.json", false, false)).toBe("json");
  });

  it("distinguishes a closed folder from an open folder", () => {
    // A named folder: distinct closed/open glyphs.
    const closedSrc = iconForEntry("src", true, false);
    const openSrc = iconForEntry("src", true, true);
    expect(closedSrc).toBe("folder-src");
    expect(openSrc).toBe("folder-src-open");
    expect(openSrc).not.toBe(closedSrc);

    // An unnamed folder still differs closed vs open via the defaults.
    const closedPlain = iconForEntry("whatever-dir", true, false);
    const openPlain = iconForEntry("whatever-dir", true, true);
    expect(closedPlain).toBe(DEFAULT_FOLDER_ICON);
    expect(openPlain).toBe(DEFAULT_FOLDER_OPEN_ICON);
    expect(openPlain).not.toBe(closedPlain);
  });

  it("falls back to the default file icon for an unknown extension", () => {
    expect(iconForEntry("mystery.zzzq", false, false)).toBe(DEFAULT_FILE_ICON);
    expect(iconForEntry("noextension", false, false)).toBe(DEFAULT_FILE_ICON);
  });
});
