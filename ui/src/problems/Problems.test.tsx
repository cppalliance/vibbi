// @vitest-environment jsdom
//
// The first component test, establishing the Solid component-testing harness
// (@solidjs/testing-library render + the reactive diagnostics store). It renders
// the real Problems panel and drives it through the store, with no IPC: the
// panel only reads `problemsByFile`, so no Tauri mock is needed here.
import { render, cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";

import { setFileDiagnostics, DIAGNOSTIC_SEVERITY } from "../editor/lsp/diagnostics";
import Problems from "./Problems";

afterEach(() => {
  cleanup();
  // Reset the module-global store so tests do not leak diagnostics into each
  // other.
  setFileDiagnostics({ uri: "file:///a.rs", items: [] });
  setFileDiagnostics({ uri: "file:///b.ts", items: [] });
});

describe("Problems panel", () => {
  it("shows the empty state when there are no diagnostics", () => {
    const { getByText } = render(() => <Problems />);
    expect(getByText("No problems have been detected.")).toBeTruthy();
  });

  it("lists a published diagnostic under its file", () => {
    setFileDiagnostics({
      uri: "file:///a.rs",
      items: [
        {
          severity: DIAGNOSTIC_SEVERITY.error,
          message: "mismatched types",
          source: "rustc",
          line: 4,
          character: 2,
        },
      ],
    });
    const { getByText } = render(() => <Problems />);
    expect(getByText("mismatched types")).toBeTruthy();
    // The file name (basename of the URI) heads the group.
    expect(getByText("a.rs")).toBeTruthy();
    // The 0-based position is shown 1-based.
    expect(getByText("5:3")).toBeTruthy();
  });
});
