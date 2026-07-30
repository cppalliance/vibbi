import { describe, expect, it } from "vitest";

import {
  firstItemIndex,
  lastItemIndex,
  nextItemIndex,
  nextMenuIndex,
  prevItemIndex,
  prevMenuIndex,
} from "./menuNav";
import { type MenuItem } from "./menus";

// A dropdown shaped like the real File menu: command rows split by separators,
// so the separator-skipping paths are exercised at both ends.
const items: readonly MenuItem[] = [
  { commandId: "a" },
  { separator: true },
  { commandId: "b" },
  { separator: true },
  { commandId: "c" },
];

describe("top-level menu index math", () => {
  it("advances and wraps past the last menu", () => {
    expect(nextMenuIndex(0, 5)).toBe(1);
    expect(nextMenuIndex(4, 5)).toBe(0);
  });

  it("retreats and wraps past the first menu", () => {
    expect(prevMenuIndex(1, 5)).toBe(0);
    expect(prevMenuIndex(0, 5)).toBe(4);
  });

  it("treats -1 (nothing focused) as before the first menu", () => {
    expect(nextMenuIndex(-1, 5)).toBe(0);
  });

  it("returns -1 for an empty menu bar", () => {
    expect(nextMenuIndex(0, 0)).toBe(-1);
    expect(prevMenuIndex(0, 0)).toBe(-1);
  });
});

describe("dropdown row index math", () => {
  it("finds the first and last selectable rows", () => {
    expect(firstItemIndex(items)).toBe(0);
    expect(lastItemIndex(items)).toBe(4);
  });

  it("skips separators moving down and wraps to the top", () => {
    expect(nextItemIndex(items, 0)).toBe(2);
    expect(nextItemIndex(items, 2)).toBe(4);
    expect(nextItemIndex(items, 4)).toBe(0);
  });

  it("skips separators moving up and wraps to the bottom", () => {
    expect(prevItemIndex(items, 4)).toBe(2);
    expect(prevItemIndex(items, 2)).toBe(0);
    expect(prevItemIndex(items, 0)).toBe(4);
  });

  it("lands on the first row when starting from -1", () => {
    expect(nextItemIndex(items, -1)).toBe(0);
  });

  it("never lands on a leading or trailing separator", () => {
    const padded: readonly MenuItem[] = [
      { separator: true },
      { commandId: "only" },
      { separator: true },
    ];
    expect(firstItemIndex(padded)).toBe(1);
    expect(lastItemIndex(padded)).toBe(1);
    expect(nextItemIndex(padded, 1)).toBe(1);
    expect(prevItemIndex(padded, 1)).toBe(1);
  });

  it("returns -1 when a menu has no selectable rows", () => {
    const empty: readonly MenuItem[] = [{ separator: true }];
    expect(firstItemIndex(empty)).toBe(-1);
    expect(lastItemIndex(empty)).toBe(-1);
    expect(nextItemIndex(empty, 0)).toBe(-1);
    expect(prevItemIndex(empty, 0)).toBe(-1);
    expect(nextItemIndex([], 0)).toBe(-1);
  });
});
