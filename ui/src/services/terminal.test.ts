import { describe, expect, it } from "vitest";

import { nextTerminalId } from "./terminal";

describe("nextTerminalId", () => {
  it("starts at terminal-1 when no terminal panels exist", () => {
    expect(nextTerminalId([])).toBe("terminal-1");
  });

  it("returns max terminal-<n> + 1, filling gaps at the top", () => {
    expect(nextTerminalId(["terminal-1", "terminal-3"])).toBe("terminal-4");
  });

  it("treats the legacy singleton 'terminal' id as number 0", () => {
    expect(nextTerminalId(["terminal"])).toBe("terminal-1");
    expect(nextTerminalId(["terminal", "terminal-5"])).toBe("terminal-6");
  });

  it("ignores non-terminal panel ids, including the bottom-panel siblings", () => {
    expect(
      nextTerminalId([
        "editor:welcome",
        "terminal",
        "sidebar",
        "problems",
        "output",
        "chat-2",
      ]),
    ).toBe("terminal-1");
  });

  it("ignores malformed terminal-<x> suffixes that are not integers", () => {
    expect(nextTerminalId(["terminal-foo", "terminal-2"])).toBe("terminal-3");
  });

  it("is collision-safe against a restored terminal tab", () => {
    expect(nextTerminalId(["terminal-2"])).toBe("terminal-3");
  });
});
