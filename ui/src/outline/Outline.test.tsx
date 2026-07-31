// @vitest-environment jsdom
//
// Component test for the Outline view's states that need no language server: it
// shows an explanatory empty state when no editor is active. (The populated tree
// is driven by an LSP request and is exercised through the pure
// normalizeDocumentSymbols/symbolPathAtPosition unit tests.)
import { render, cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";

import Outline from "./Outline";

afterEach(cleanup);

describe("Outline view", () => {
  it("shows a no-editor message when nothing is active", () => {
    // No editor has been activated in this isolated test, so activeEditorDoc()
    // is null and the view explains why it is empty.
    const { getByText } = render(() => <Outline />);
    expect(getByText("No editor is active.")).toBeTruthy();
  });
});
