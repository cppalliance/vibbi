// The application menu bar, rendered as HTML to match the existing Solid shell
// (a native Tauri Menu was the alternative; HTML keeps every menu action on the
// same in-webview command path the palette already uses and needs no extra
// capability). It is driven entirely by the command registry: each dropdown row
// is a command looked up by id from the shared `MENUS` model, showing that
// command's title and keybinding and running it through `commands.run`. So the
// menu and the command palette are two views of one registry and cannot drift.
//
// Keyboard access mirrors VS Code: Alt+<mnemonic> opens a menu and focuses its
// first item, a bare Alt tap focuses the bar without opening a dropdown, arrows
// move between menus and rows, Enter/Space run the focused command, and Escape
// steps back out. Alt+<mnemonic> and the arrow/Enter/Escape handling live here
// (this component owns them); Shell.tsx owns the Ctrl chords and never touches
// Alt or the arrows, so the two keydown owners do not collide.
import {
  For,
  Show,
  createEffect,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";

import { commands, openCommandPalette } from "../commands/builtins";
import {
  firstItemIndex,
  lastItemIndex,
  nextItemIndex,
  nextMenuIndex,
  prevItemIndex,
  prevMenuIndex,
} from "./menuNav";
import {
  MENUS,
  isCommandItem,
  menuForMnemonic,
  mnemonicIndex,
  type Menu,
  type MenuItem,
} from "./menus";

export function MenuBar(): JSX.Element {
  // The label of the currently open menu, or null when no dropdown is showing.
  const [open, setOpen] = createSignal<string | null>(null);
  // Index of the top-level menu with keyboard focus, or null when the bar is
  // not keyboard-engaged. Distinct from `open`: the bar can be focused with no
  // dropdown open (VS Code's "tap Alt" state).
  const [activeIndex, setActiveIndex] = createSignal<number | null>(null);
  // Index (into the active menu's full items array, separators included) of the
  // focused dropdown row, or null when no row is targeted.
  const [itemIndex, setItemIndex] = createSignal<number | null>(null);
  // True while Alt is held, so the mnemonic characters underline like VS Code.
  const [altHeld, setAltHeld] = createSignal(false);

  let barRef: HTMLDivElement | undefined;
  const buttonRefs: (HTMLButtonElement | undefined)[] = [];

  // Only move DOM focus for keyboard-driven state changes; pointer hover/click
  // must not yank focus away from the mouse. Set by the handlers below, read
  // (non-reactively) by the roving-focus effect.
  let keyboardNav = false;
  // Whether a lone Alt press is still a candidate for the "tap Alt" gesture.
  let altTap = false;
  // The element focused before the bar engaged, restored when it disengages.
  let restoreFocus: HTMLElement | null = null;

  const isEngaged = (): boolean => activeIndex() !== null || open() !== null;

  // Remember where focus was so Escape / Alt can hand it back to the app.
  const captureRestore = (): void => {
    if (!isEngaged()) {
      const el = document.activeElement;
      restoreFocus =
        el instanceof HTMLElement && !(barRef?.contains(el) ?? false) ? el : null;
    }
  };

  // Leave the menu bar entirely and return focus to the app.
  const disengage = (): void => {
    setOpen(null);
    setItemIndex(null);
    setActiveIndex(null);
    const el = restoreFocus;
    restoreFocus = null;
    queueMicrotask(() => el?.focus());
  };

  // Collapse all menu state without restoring focus (used for outside clicks,
  // where focus naturally lands wherever the pointer went).
  const collapse = (): void => {
    setOpen(null);
    setItemIndex(null);
    setActiveIndex(null);
    restoreFocus = null;
  };

  // Open the menu at `index`; when `focusFirst` is set, target its first row.
  const openMenuAt = (index: number, focusFirst: boolean): void => {
    const menu = MENUS[index];
    if (!menu) {
      return;
    }
    setActiveIndex(index);
    setOpen(menu.label);
    if (focusFirst) {
      const first = firstItemIndex(menu.items);
      setItemIndex(first >= 0 ? first : null);
    } else {
      setItemIndex(null);
    }
  };

  // Focus the first top-level button without opening a dropdown, or leave the
  // bar if it is already engaged (VS Code's Alt-again toggle).
  const toggleBarFocus = (): void => {
    if (isEngaged()) {
      disengage();
      return;
    }
    captureRestore();
    keyboardNav = true;
    setOpen(null);
    setItemIndex(null);
    setActiveIndex(0);
  };

  // Roving focus: after a keyboard-driven change, focus the targeted dropdown
  // row when one is open, otherwise the active top-level button. Effects run
  // after Solid has mounted the dropdown, so the row element already exists.
  createEffect(() => {
    const active = activeIndex();
    const isOpen = open() !== null;
    const item = itemIndex();
    if (!keyboardNav || active === null) {
      return;
    }
    if (isOpen && item !== null && barRef) {
      const row = barRef.querySelector<HTMLButtonElement>(
        `.vibbi-menu-dropdown [data-index="${item}"]`,
      );
      row?.focus();
      return;
    }
    buttonRefs[active]?.focus();
  });

  const toggle = (index: number): void => {
    keyboardNav = false;
    const menu = MENUS[index];
    if (!menu) {
      return;
    }
    if (open() === menu.label) {
      setOpen(null);
      setItemIndex(null);
      setActiveIndex(index);
      return;
    }
    captureRestore();
    setActiveIndex(index);
    setOpen(menu.label);
    setItemIndex(null);
  };

  // Hovering a top-level label switches menus only while one is already open,
  // matching the usual menu-bar feel (click to open, then hover to browse).
  const hover = (index: number): void => {
    if (open() === null) {
      return;
    }
    keyboardNav = false;
    const menu = MENUS[index];
    if (!menu) {
      return;
    }
    setActiveIndex(index);
    setOpen(menu.label);
    setItemIndex(null);
  };

  const runItem = (commandId: string): void => {
    collapse();
    void commands.run(commandId);
  };

  onMount(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (barRef && !barRef.contains(event.target as Node)) {
        collapse();
      }
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      // Alt+<mnemonic>: open that menu and focus its first row. Gated so AltGr
      // (Ctrl+Alt on some layouts) and any Shift/Meta combo is never hijacked.
      if (
        event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        event.key.length === 1
      ) {
        const label = menuForMnemonic(MENUS, event.key);
        if (label) {
          event.preventDefault();
          altTap = false;
          keyboardNav = true;
          captureRestore();
          openMenuAt(
            MENUS.findIndex((menu) => menu.label === label),
            true,
          );
          return;
        }
      }

      // A bare Alt press starts a candidate "tap Alt" gesture and turns on the
      // mnemonic underline; it is confirmed on keyup if nothing intervenes.
      if (
        event.key === "Alt" &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.shiftKey &&
        !event.repeat
      ) {
        altTap = true;
        setAltHeld(true);
        return;
      }

      // Any other key means Alt was used as a combo, not a tap.
      if (event.key !== "Alt") {
        altTap = false;
      }

      // The remaining navigation only applies once the bar is engaged, so the
      // arrows and Enter stay available to the rest of the app otherwise.
      if (!isEngaged()) {
        return;
      }

      const active = activeIndex();
      const menu = active === null ? undefined : MENUS[active];

      switch (event.key) {
        case "ArrowRight":
        case "ArrowLeft": {
          event.preventDefault();
          keyboardNav = true;
          const current = active ?? 0;
          const next =
            event.key === "ArrowRight"
              ? nextMenuIndex(current, MENUS.length)
              : prevMenuIndex(current, MENUS.length);
          if (open() !== null) {
            openMenuAt(next, true);
          } else {
            setActiveIndex(next);
          }
          return;
        }
        case "ArrowDown": {
          event.preventDefault();
          if (!menu || active === null) {
            return;
          }
          keyboardNav = true;
          if (open() === null) {
            openMenuAt(active, true);
          } else {
            setItemIndex(nextItemIndex(menu.items, itemIndex() ?? -1));
          }
          return;
        }
        case "ArrowUp": {
          event.preventDefault();
          if (!menu || active === null) {
            return;
          }
          keyboardNav = true;
          if (open() === null) {
            openMenuAt(active, false);
            const last = lastItemIndex(menu.items);
            setItemIndex(last >= 0 ? last : null);
          } else {
            setItemIndex(prevItemIndex(menu.items, itemIndex() ?? menu.items.length));
          }
          return;
        }
        case "Home": {
          if (open() === null || !menu) {
            return;
          }
          event.preventDefault();
          keyboardNav = true;
          const first = firstItemIndex(menu.items);
          setItemIndex(first >= 0 ? first : null);
          return;
        }
        case "End": {
          if (open() === null || !menu) {
            return;
          }
          event.preventDefault();
          keyboardNav = true;
          const last = lastItemIndex(menu.items);
          setItemIndex(last >= 0 ? last : null);
          return;
        }
        case "Enter":
        case " ":
        case "Spacebar": {
          event.preventDefault();
          if (!menu || active === null) {
            return;
          }
          if (open() === null) {
            keyboardNav = true;
            openMenuAt(active, true);
            return;
          }
          const index = itemIndex();
          if (index === null) {
            return;
          }
          const item = menu.items[index];
          if (item && isCommandItem(item)) {
            runItem(item.commandId);
          }
          return;
        }
        case "Escape": {
          event.preventDefault();
          keyboardNav = true;
          if (open() !== null) {
            // Close the dropdown but keep the bar focused on its button.
            setOpen(null);
            setItemIndex(null);
          } else {
            disengage();
          }
          return;
        }
        default:
          return;
      }
    };

    const onKeyUp = (event: KeyboardEvent): void => {
      if (event.key !== "Alt") {
        return;
      }
      setAltHeld(false);
      if (altTap) {
        altTap = false;
        event.preventDefault();
        toggleBarFocus();
      }
    };

    // Alt-Tabbing away drops the underline and cancels a pending tap.
    const onBlur = (): void => {
      altTap = false;
      setAltHeld(false);
    };

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    onCleanup(() => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    });
  });

  return (
    <div class="vibbi-menubar" role="menubar" ref={barRef} data-tauri-drag-region>
      <span class="vibbi-menubar-title" data-tauri-drag-region>vibbi</span>
      <For each={MENUS}>
        {(menu, index) => (
          <MenuButton
            menu={menu}
            open={open() === menu.label}
            altHeld={altHeld()}
            roving={(activeIndex() ?? 0) === index()}
            setButtonRef={(el) => (buttonRefs[index()] = el)}
            onToggle={() => toggle(index())}
            onHover={() => hover(index())}
            onRun={runItem}
          />
        )}
      </For>
      <span class="vibbi-statusbar-spacer" data-tauri-drag-region />
      <button
        type="button"
        class="vibbi-menubar-cmd"
        title="Show All Commands (Ctrl+Shift+P)"
        onClick={() => openCommandPalette()}
      >
        {"\u2318 Commands"}
      </button>
    </div>
  );
}

// One top-level menu: its label button and, when open, the dropdown of items.
function MenuButton(props: {
  menu: Menu;
  open: boolean;
  altHeld: boolean;
  roving: boolean;
  setButtonRef: (el: HTMLButtonElement) => void;
  onToggle: () => void;
  onHover: () => void;
  onRun: (commandId: string) => void;
}) {
  return (
    <div class="vibbi-menu">
      <button
        type="button"
        class="vibbi-menubar-item"
        classList={{ active: props.open }}
        role="menuitem"
        aria-haspopup="true"
        aria-expanded={props.open}
        tabindex={props.roving ? 0 : -1}
        ref={props.setButtonRef}
        onClick={props.onToggle}
        onPointerEnter={props.onHover}
      >
        <MenuLabel menu={props.menu} altHeld={props.altHeld} />
      </button>
      <Show when={props.open}>
        <div class="vibbi-menu-dropdown" role="menu" aria-label={props.menu.label}>
          <For each={props.menu.items}>
            {(item, index) => <MenuRow item={item} index={index()} onRun={props.onRun} />}
          </For>
        </div>
      </Show>
    </div>
  );
}

// The top-level label, with its mnemonic character underlined while Alt is
// held. Rendering the same characters either way keeps the layout from shifting
// when the underline appears.
function MenuLabel(props: { menu: Menu; altHeld: boolean }): JSX.Element {
  const index = (): number => mnemonicIndex(props.menu);
  return (
    <Show when={props.altHeld && index() >= 0} fallback={props.menu.label}>
      {props.menu.label.slice(0, index())}
      <u class="vibbi-menu-mnemonic">{props.menu.label.slice(index(), index() + 1)}</u>
      {props.menu.label.slice(index() + 1)}
    </Show>
  );
}

// One dropdown row: a separator, or a command rendered with its registry title
// and keybinding. A command id absent from the registry renders nothing (the
// menus.test.ts guard makes that unreachable in practice). `index` is the row's
// position in the menu's full items array, exposed as `data-index` so the bar
// can move keyboard focus to it by number.
function MenuRow(props: {
  item: MenuItem;
  index: number;
  onRun: (commandId: string) => void;
}) {
  if (!isCommandItem(props.item)) {
    return <div class="vibbi-menu-separator" role="separator" />;
  }
  const command = commands.get(props.item.commandId);
  return (
    <Show when={command}>
      {(cmd) => (
        <button
          type="button"
          class="vibbi-menu-row"
          role="menuitem"
          tabindex={-1}
          data-index={props.index}
          onClick={() => props.onRun(cmd().id)}
        >
          <span class="vibbi-menu-row-label">{cmd().title}</span>
          <Show when={cmd().keybinding}>
            <span class="vibbi-menu-row-key">{cmd().keybinding}</span>
          </Show>
        </button>
      )}
    </Show>
  );
}
