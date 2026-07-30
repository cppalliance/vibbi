import { describe, expect, it } from "vitest";
import type { EditorView } from "@codemirror/view";

import {
  registerView,
  unregisterView,
  viewCount,
  viewForDoc,
} from "./viewSync";

// A stand-in for an EditorView: viewSync's bookkeeping only stores and compares
// view identities, so a distinct object per "view" is enough to exercise it.
function fakeView(): EditorView {
  return {} as EditorView;
}

describe("viewSync bookkeeping", () => {
  it("tracks multiple views per document (a split)", () => {
    const a = fakeView();
    const b = fakeView();
    registerView("doc-x", a);
    registerView("doc-x", b);
    expect(viewCount("doc-x")).toBe(2);
    // The first registered view is returned for reveal.
    expect(viewForDoc("doc-x")).toBe(a);
    unregisterView("doc-x", a);
    unregisterView("doc-x", b);
  });

  it("unregister returns the remaining count and clears the entry at zero", () => {
    const a = fakeView();
    const b = fakeView();
    registerView("doc-y", a);
    registerView("doc-y", b);
    expect(unregisterView("doc-y", a)).toBe(1);
    expect(viewForDoc("doc-y")).toBe(b);
    expect(unregisterView("doc-y", b)).toBe(0);
    expect(viewCount("doc-y")).toBe(0);
    expect(viewForDoc("doc-y")).toBeUndefined();
  });

  it("registering the same view twice does not double-count", () => {
    const a = fakeView();
    registerView("doc-z", a);
    registerView("doc-z", a);
    expect(viewCount("doc-z")).toBe(1);
    unregisterView("doc-z", a);
  });

  it("unregistering an unknown document is a no-op", () => {
    expect(unregisterView("nope", fakeView())).toBe(0);
  });
});
