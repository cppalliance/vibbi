import { describe, expect, it } from "vitest";

import { isChatPanelId, isEditorPanelId, isTerminalPanelId } from "./panelKind";

describe("isEditorPanelId", () => {
  it("is true for editor panel ids", () => {
    expect(isEditorPanelId("editor:welcome")).toBe(true);
    expect(isEditorPanelId("editor:doc-42")).toBe(true);
  });

  it("is false for the side bar, chat, and placeholder panels", () => {
    expect(isEditorPanelId("sidebar")).toBe(false);
    expect(isEditorPanelId("chat-1")).toBe(false);
    expect(isEditorPanelId("terminal")).toBe(false);
    expect(isEditorPanelId("")).toBe(false);
  });
});

describe("isChatPanelId", () => {
  it("is true for chat panel ids", () => {
    expect(isChatPanelId("chat-1")).toBe(true);
    expect(isChatPanelId("chat-12")).toBe(true);
  });

  it("is false for non-chat panels", () => {
    expect(isChatPanelId("editor:welcome")).toBe(false);
    expect(isChatPanelId("sidebar")).toBe(false);
    // The legacy singleton id has no dash, so it is not a `chat-<n>` tab.
    expect(isChatPanelId("chat")).toBe(false);
  });
});

describe("isTerminalPanelId", () => {
  it("is true for terminal-<n> tabs", () => {
    expect(isTerminalPanelId("terminal-1")).toBe(true);
    expect(isTerminalPanelId("terminal-12")).toBe(true);
  });

  it("is true for the legacy singleton 'terminal' id the default layout seeds", () => {
    expect(isTerminalPanelId("terminal")).toBe(true);
  });

  it("is false for the bottom-panel siblings and other regions", () => {
    // Problems and Output share the terminal's group but are not terminals.
    expect(isTerminalPanelId("problems")).toBe(false);
    expect(isTerminalPanelId("output")).toBe(false);
    expect(isTerminalPanelId("editor:welcome")).toBe(false);
    expect(isTerminalPanelId("sidebar")).toBe(false);
    expect(isTerminalPanelId("chat-1")).toBe(false);
    expect(isTerminalPanelId("")).toBe(false);
  });
});
