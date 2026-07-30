import { describe, expect, it } from "vitest";

import {
  applyDelta,
  emptyConversation,
  startTurn,
  toRequestMessages,
  type ConversationState,
} from "./conversation";

// Begins a turn on an empty conversation, the fixture most tests build on.
function opened(text = "hello"): ConversationState {
  return startTurn(emptyConversation, { userId: "u1", assistantId: "a1" }, text);
}

describe("startTurn", () => {
  it("appends a completed user turn and an empty in-flight assistant turn", () => {
    const state = opened("what is 2 + 2?");
    expect(state.streaming).toBe(true);
    expect(state.messages).toHaveLength(2);

    const [user, assistant] = state.messages;
    expect(user).toMatchObject({
      id: "u1",
      role: "user",
      content: "what is 2 + 2?",
      status: "complete",
    });
    expect(assistant).toMatchObject({
      id: "a1",
      role: "assistant",
      content: "",
      status: "streaming",
    });
  });
});

describe("applyDelta accumulation", () => {
  it("accumulates textDelta fragments into the in-flight assistant turn in order", () => {
    let state = opened();
    state = applyDelta(state, { type: "messageStart" });
    state = applyDelta(state, { type: "textDelta", text: "2 + " });
    state = applyDelta(state, { type: "textDelta", text: "2 " });
    state = applyDelta(state, { type: "textDelta", text: "= 4" });

    // startTurn appended the user + assistant turns, so index 1 is present.
    const assistant = state.messages[1]!;
    expect(assistant.content).toBe("2 + 2 = 4");
    expect(assistant.status).toBe("streaming");
    expect(state.streaming).toBe(true);
  });

  it("does not touch the user turn while streaming", () => {
    let state = opened("keep me");
    state = applyDelta(state, { type: "textDelta", text: "reply" });
    // Index 0 is the user turn appended by startTurn.
    expect(state.messages[0]!.content).toBe("keep me");
  });
});

describe("applyDelta finalize", () => {
  it("marks the assistant turn complete and clears streaming on messageStop", () => {
    let state = opened();
    state = applyDelta(state, { type: "textDelta", text: "done" });
    state = applyDelta(state, { type: "messageStop" });

    expect(state.streaming).toBe(false);
    // Index 1 is the assistant turn appended by startTurn.
    expect(state.messages[1]!).toMatchObject({ content: "done", status: "complete" });
  });

  it("ignores a stray textDelta after finalization instead of corrupting the turn", () => {
    let state = opened();
    state = applyDelta(state, { type: "textDelta", text: "final" });
    state = applyDelta(state, { type: "messageStop" });
    const after = applyDelta(state, { type: "textDelta", text: "LATE" });

    // Index 1 is the assistant turn appended by startTurn.
    expect(after.messages[1]!.content).toBe("final");
  });
});

describe("applyDelta error", () => {
  it("records an error on the in-flight turn and stops streaming", () => {
    let state = opened();
    state = applyDelta(state, { type: "textDelta", text: "partial" });
    state = applyDelta(state, {
      type: "error",
      message: "Set ANTHROPIC_API_KEY in the environment, then try again.",
    });

    expect(state.streaming).toBe(false);
    // Index 1 is the assistant turn appended by startTurn.
    const assistant = state.messages[1]!;
    expect(assistant.status).toBe("error");
    expect(assistant.error).toContain("ANTHROPIC_API_KEY");
    // The partial text is preserved alongside the error.
    expect(assistant.content).toBe("partial");
  });
});

describe("toRequestMessages", () => {
  it("sends finished, non-empty turns and omits the in-flight assistant placeholder", () => {
    const state = opened("first question");
    const request = toRequestMessages(state);
    expect(request).toEqual([{ role: "user", content: "first question" }]);
  });

  it("includes a completed assistant turn once it finalizes", () => {
    let state = opened("q");
    state = applyDelta(state, { type: "textDelta", text: "a" });
    state = applyDelta(state, { type: "messageStop" });
    expect(toRequestMessages(state)).toEqual([
      { role: "user", content: "q" },
      { role: "assistant", content: "a" },
    ]);
  });
});
