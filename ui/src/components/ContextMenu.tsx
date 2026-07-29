// Context-menu primitive: renders the single open menu from the service at its
// anchor point, closing on item activation, Escape, or any outside pointer
// press. Hand-rolled for the same reason as QuickPick - a menu of buttons with
// role="menu"/"menuitem" is small and dependency-free.
import { For, Show, onCleanup, onMount } from "solid-js";

import {
  closeContextMenu,
  contextMenu,
  type ContextMenuItem,
} from "../services/contextMenu";

export function ContextMenu() {
  let menuEl: HTMLDivElement | undefined;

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
          style={{ left: `${state().x}px`, top: `${state().y}px` }}
        >
          <For each={state().items}>
            {(item) => (
              <Show
                when={!item.separator}
                fallback={<div class="vibbi-context-separator" role="separator" />}
              >
                <button
                  type="button"
                  role="menuitem"
                  class="vibbi-context-item"
                  disabled={item.disabled}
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
