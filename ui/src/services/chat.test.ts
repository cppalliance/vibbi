import { describe, expect, it } from "vitest";

import { nextChatId } from "./chat";

describe("nextChatId", () => {
  it("starts at chat-1 when no chat panels exist", () => {
    expect(nextChatId([])).toBe("chat-1");
  });

  it("returns max chat-<n> + 1, filling gaps at the top", () => {
    expect(nextChatId(["chat-1", "chat-3"])).toBe("chat-4");
  });

  it("ignores non-chat panel ids", () => {
    expect(nextChatId(["editor:welcome", "terminal", "sidebar", "chat-2"])).toBe(
      "chat-3",
    );
  });

  it("treats the legacy singleton 'chat' id as number 0", () => {
    expect(nextChatId(["chat"])).toBe("chat-1");
    expect(nextChatId(["chat", "chat-5"])).toBe("chat-6");
  });

  it("ignores malformed chat-<x> suffixes that are not integers", () => {
    expect(nextChatId(["chat-foo", "chat-2"])).toBe("chat-3");
  });
});
