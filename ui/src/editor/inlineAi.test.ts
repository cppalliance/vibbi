import { describe, expect, it } from "vitest";

import { shouldAutoTrigger } from "./inlineAi";

describe("shouldAutoTrigger", () => {
  it("triggers only when auto is on, the change was typing, and none is showing", () => {
    expect(shouldAutoTrigger(true, true, false)).toBe(true);
  });

  it("does not trigger when auto mode is off", () => {
    expect(shouldAutoTrigger(false, true, false)).toBe(false);
  });

  it("does not trigger for a non-typing change (programmatic/mirrored)", () => {
    expect(shouldAutoTrigger(true, false, false)).toBe(false);
  });

  it("does not trigger while a suggestion is already showing", () => {
    expect(shouldAutoTrigger(true, true, true)).toBe(false);
  });
});
