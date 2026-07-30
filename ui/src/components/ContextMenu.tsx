// Context-menu primitive: renders the single open menu from the service at its
// anchor point, closing on item activation, Escape, or any outside pointer
// press. Hand-rolled for the same reason as QuickPick - a menu of buttons with
// role="menu"/"menuitem" is small and dependency-free.
import { For, Show, createEffect, createSignal, onCleanup, onMount } from "solid-js";

import {
  clampMenuPosition,
  closeContextMenu,
  contextMenu,
  type ContextMenuItem,
} from "../services/contextMenu";

export function ContextMenu() {
  let menuEl: HTMLDivElement | undefined;
  const [active, setActive] = createSignal(-1);
  // The resolved on-screen position. Seeded to the anchor synchronously so the
  // first paint is at the click point, then refined once the menu is measured
  // so it never spills off the viewport (e.g. a bottom-edge row flips upward).
  const [pos, setPos] = createSignal({ left: 0, top: 0 });

  const isSelectable = (item: ContextMenuItem | undefined) =>
    item !== undefined && !item.separator && !item.disabled;

  // When the menu opens, seed the active item to the first enabled row, place it
  // at the anchor, then move focus to the container and clamp it into view once
  // its size is known (the microtask runs before the browser paints).
  createEffect(() => {
    const state = contextMenu();
    if (state) {
      setActive(state.items.findIndex(isSelectable));
      setPos({ left: state.x, top: state.y });
      queueMicrotask(() => {
        if (!menuEl) {
          return;
        }
        menuEl.focus();
        const rect = menuEl.getBoundingClientRect();
        setPos(
          clampMenuPosition(
            state.x,
            state.y,
            rect,
            window.innerWidth,
            window.innerHeight,
          ),
        );
      });
    }
  });

  // Move the active item by `delta`, skipping separators/disabled rows and
  // wrapping around the ends.
  const move = (delta: number) => {
    const items = contextMenu()?.items ?? [];
    const count = items.length;
    if (count === 0) {
      return;
    }
    let i = active();
    for (let step = 0; step < count; step += 1) {
      i = (i + delta + count) % count;
      if (isSelectable(items[i])) {
        setActive(i);
        return;
      }
    }
  };

  const moveTo = (edge: "first" | "last") => {
    const items = contextMenu()?.items ?? [];
    const index =
      edge === "first"
        ? items.findIndex(isSelectable)
        : items.reduce((acc, item, i) => (isSelectable(item) ? i : acc), -1);
    if (index >= 0) {
      setActive(index);
    }
  };

  const activateActive = () => {
    const item = contextMenu()?.items[active()];
    if (item) {
      activate(item);
    }
  };

  const onMenuKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(-1);
        break;
      case "Home":
        event.preventDefault();
        moveTo("first");
        break;
      case "End":
        event.preventDefault();
        moveTo("last");
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        activateActive();
        break;
      default:
        break;
    }
  };

  onMount(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (menuEl && !menuEl.contains(event.target as Node)) {
        closeContextMenu();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeContextMenu();
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    onCleanup(() => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    });
  });

  const activate = (item: ContextMenuItem) => {
    if (item.disabled || item.separator) {
      return;
    }
    closeContextMenu();
    item.run?.();
  };

  return (
    <Show when={contextMenu()}>
      {(state) => (
        <div
          ref={menuEl}
          class="vibbi-context-menu"
          role="menu"
          tabindex={-1}
          aria-activedescendant={`vibbi-context-item-${active()}`}
          style={{ left: `${pos().left}px`, top: `${pos().top}px` }}
          onKeyDown={onMenuKeyDown}
        >
          <For each={state().items}>
            {(item, index) => (
              <Show
                when={!item.separator}
                fallback={<div class="vibbi-context-separator" role="separator" />}
              >
                <button
                  id={`vibbi-context-item-${index()}`}
                  type="button"
                  role="menuitem"
                  class="vibbi-context-item"
                  classList={{ active: index() === active() }}
                  disabled={item.disabled}
                  onMouseEnter={() => setActive(index())}
                  onClick={() => activate(item)}
                >
                  {item.label}
                </button>
              </Show>
            )}
          </For>
        </div>
      )}
    </Show>
  );
}
