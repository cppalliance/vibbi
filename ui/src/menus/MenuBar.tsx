// The application menu bar, rendered as HTML to match the existing Solid shell
// (a native Tauri Menu was the alternative; HTML keeps every menu action on the
// same in-webview command path the palette already uses and needs no extra
// capability). It is driven entirely by the command registry: each dropdown row
// is a command looked up by id from the shared `MENUS` model, showing that
// command's title and keybinding and running it through `commands.run`. So the
// menu and the command palette are two views of one registry and cannot drift.
import { For, Show, createSignal, onCleanup, onMount, type JSX } from "solid-js";

import { commands, openCommandPalette } from "../commands/builtins";
import { MENUS, isCommandItem, type Menu, type MenuItem } from "./menus";

export function MenuBar(): JSX.Element {
  // The label of the currently open menu, or null when none is open.
  const [open, setOpen] = createSignal<string | null>(null);
  let barRef: HTMLDivElement | undefined;

  const toggle = (label: string) =>
    setOpen((current) => (current === label ? null : label));

  // Hovering a top-level label switches menus only while one is already open,
  // matching the usual menu-bar feel (click to open, then hover to browse).
  const hover = (label: string) => {
    if (open() !== null) {
      setOpen(label);
    }
  };

  const close = () => setOpen(null);

  const runItem = (commandId: string) => {
    close();
    void commands.run(commandId);
  };

  onMount(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (barRef && !barRef.contains(event.target as Node)) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        close();
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    onCleanup(() => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    });
  });

  return (
    <div class="vibbi-menubar" ref={barRef} data-tauri-drag-region>
      <span class="vibbi-menubar-title" data-tauri-drag-region>vibbi</span>
      <For each={MENUS}>{(menu) => <MenuButton menu={menu} open={open() === menu.label} onToggle={() => toggle(menu.label)} onHover={() => hover(menu.label)} onRun={runItem} />}</For>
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
        aria-haspopup="true"
        aria-expanded={props.open}
        onClick={props.onToggle}
        onPointerEnter={props.onHover}
      >
        {props.menu.label}
      </button>
      <Show when={props.open}>
        <div class="vibbi-menu-dropdown" role="menu">
          <For each={props.menu.items}>
            {(item) => <MenuRow item={item} onRun={props.onRun} />}
          </For>
        </div>
      </Show>
    </div>
  );
}

// One dropdown row: a separator, or a command rendered with its registry title
// and keybinding. A command id absent from the registry renders nothing (the
// menus.test.ts guard makes that unreachable in practice).
function MenuRow(props: { item: MenuItem; onRun: (commandId: string) => void }) {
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
