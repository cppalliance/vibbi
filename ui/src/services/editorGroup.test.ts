import { describe, expect, it } from "vitest";

import { chooseEditorGroupTarget, type GroupSnapshot } from "./editorGroup";

describe("chooseEditorGroupTarget", () => {
  it("joins an existing editor group as a tab", () => {
    const groups: GroupSnapshot[] = [
      { id: "g-side", panelIds: ["sidebar"] },
      { id: "g-editors", panelIds: ["editor:a", "editor:b"] },
      { id: "g-chat", panelIds: ["chat-1"] },
    ];
    expect(chooseEditorGroupTarget(groups)).toEqual({
      referenceGroup: "g-editors",
      direction: "within",
    });
  });

  it("opens a new group above a neutral group when no editor group exists", () => {
    const groups: GroupSnapshot[] = [
      { id: "g-side", panelIds: ["sidebar"] },
      { id: "g-panel", panelIds: ["terminal", "problems", "output"] },
      { id: "g-chat", panelIds: ["chat-1", "chat-2"] },
    ];
    expect(chooseEditorGroupTarget(groups)).toEqual({
      referenceGroup: "g-panel",
      direction: "above",
    });
  });

  it("never targets the side bar or a chat group", () => {
    const groups: GroupSnapshot[] = [
      { id: "g-side", panelIds: ["sidebar"] },
      { id: "g-chat", panelIds: ["chat-1"] },
    ];
    // Only reserved groups exist: open a new center group to the right of the
    // side bar rather than dropping into the tree or the agent.
    expect(chooseEditorGroupTarget(groups)).toEqual({
      referenceGroup: "g-side",
      direction: "right",
    });
  });

  it("falls back to the left of a chat group when there is no side bar", () => {
    const groups: GroupSnapshot[] = [{ id: "g-chat", panelIds: ["chat-1"] }];
    expect(chooseEditorGroupTarget(groups)).toEqual({
      referenceGroup: "g-chat",
      direction: "left",
    });
  });

  it("returns undefined for an empty dock", () => {
    expect(chooseEditorGroupTarget([])).toBeUndefined();
  });

  it("treats a group holding both an editor and a chat tab as an editor group", () => {
    // A degenerate mix should still resolve to a tab in that group (editor
    // classification wins), never spawn a stray group.
    const groups: GroupSnapshot[] = [
      { id: "g-mixed", panelIds: ["chat-1", "editor:a"] },
    ];
    expect(chooseEditorGroupTarget(groups)).toEqual({
      referenceGroup: "g-mixed",
      direction: "within",
    });
  });
});
