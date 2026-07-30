// Pure index math for menu-bar keyboard navigation. Kept free of Solid and the
// DOM so every wrap-around and separator-skip rule is unit-testable in
// isolation; MenuBar.tsx layers focus and rendering on top of these.
import { isCommandItem, type MenuItem } from "./menus";

// The next top-level menu index, wrapping from the last back to the first. A
// `current` of -1 (nothing focused) yields the first menu.
export function nextMenuIndex(current: number, count: number): number {
  if (count <= 0) {
    return -1;
  }
  return (((current + 1) % count) + count) % count;
}

// The previous top-level menu index, wrapping from the first to the last.
export function prevMenuIndex(current: number, count: number): number {
  if (count <= 0) {
    return -1;
  }
  return (((current - 1) % count) + count) % count;
}

// The first selectable (non-separator) row index in a dropdown, or -1 when the
// menu holds no command items.
export function firstItemIndex(items: readonly MenuItem[]): number {
  return items.findIndex((item) => isCommandItem(item));
}

// The last selectable (non-separator) row index in a dropdown, or -1 when the
// menu holds no command items.
export function lastItemIndex(items: readonly MenuItem[]): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    const item = items[i];
    if (item && isCommandItem(item)) {
      return i;
    }
  }
  return -1;
}

// The next selectable row after `current`, wrapping past the end and skipping
// separators. `current` of -1 starts the search at the first row. Returns -1
// when the menu has no command items.
export function nextItemIndex(items: readonly MenuItem[], current: number): number {
  const count = items.length;
  if (count === 0) {
    return -1;
  }
  for (let step = 1; step <= count; step += 1) {
    const index = (((current + step) % count) + count) % count;
    const item = items[index];
    if (item && isCommandItem(item)) {
      return index;
    }
  }
  return -1;
}

// The previous selectable row before `current`, wrapping past the start and
// skipping separators. Returns -1 when the menu has no command items.
export function prevItemIndex(items: readonly MenuItem[], current: number): number {
  const count = items.length;
  if (count === 0) {
    return -1;
  }
  for (let step = 1; step <= count; step += 1) {
    const index = (((current - step) % count) + count) % count;
    const item = items[index];
    if (item && isCommandItem(item)) {
      return index;
    }
  }
  return -1;
}
