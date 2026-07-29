// Generic, reusable quick-pick overlay: a filter box over a scrollable list,
// arrow-key navigable, Enter accepts, Esc cancels. The command palette and the
// Ctrl+P file switcher are both just this component seeded with different items
// and an accept handler. Hand-rolled (not Kobalte) because the interaction is a
// listbox pattern small enough that a dependency would cost more than it saves;
// accessibility is covered with role="listbox"/"option" and aria-activedescendant.
import { For, Show, createEffect, createMemo, createSignal, onMount } from "solid-js";

import type { QuickPickItem } from "../services/quickOpen";
import { defaultPickFilter } from "../services/quickOpen";

export interface QuickPickProps<T extends QuickPickItem> {
  readonly items: readonly T[];
  readonly placeholder?: string;
  readonly onAccept: (item: T) => void;
  readonly onCancel: () => void;
  // Optional custom filter; defaults to fuzzy-matching the label.
  readonly filter?: (items: readonly T[], query: string) => T[];
}

export function QuickPick<T extends QuickPickItem>(props: QuickPickProps<T>) {
  const [query, setQuery] = createSignal("");
  const [selected, setSelected] = createSignal(0);
  let inputEl: HTMLInputElement | undefined;
  let listEl: HTMLUListElement | undefined;

  const filtered = createMemo<T[]>(() => {
    const run = props.filter ?? defaultPickFilter;
    return run(props.items, query()) as T[];
  });

  // Keep the selection in range whenever the filtered set changes.
  createEffect(() => {
    const count = filtered().length;
    if (selected() >= count) {
      setSelected(count > 0 ? count - 1 : 0);
    }
  });

  onMount(() => inputEl?.focus());

  const move = (delta: number) => {
    const count = filtered().length;
    if (count === 0) {
      return;
    }
    setSelected((i) => (i + delta + count) % count);
    scrollSelectedIntoView();
  };

  const scrollSelectedIntoView = () => {
    queueMicrotask(() => {
      const node = listEl?.querySelector<HTMLElement>('[data-selected="true"]');
      node?.scrollIntoView({ block: "nearest" });
    });
  };

  const accept = () => {
    const item = filtered()[selected()];
    if (item) {
      props.onAccept(item);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        move(1);
        break;
      case "ArrowUp":
        event.preventDefault();
        move(-1);
        break;
      case "Enter":
        event.preventDefault();
        accept();
        break;
      case "Escape":
        event.preventDefault();
        props.onCancel();
        break;
      default:
        break;
    }
  };

  return (
    <div class="vibbi-overlay-backdrop" onMouseDown={() => props.onCancel()}>
      <div
        class="vibbi-quickpick"
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputEl}
          class="vibbi-quickpick-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="vibbi-quickpick-list"
          aria-activedescendant={`vibbi-quickpick-opt-${selected()}`}
          placeholder={props.placeholder ?? "Type to search"}
          value={query()}
          onInput={(e) => {
            setQuery(e.currentTarget.value);
            setSelected(0);
          }}
          onKeyDown={onKeyDown}
        />
        <ul
          ref={listEl}
          id="vibbi-quickpick-list"
          class="vibbi-quickpick-list"
          role="listbox"
        >
          <For each={filtered()}>
            {(item, index) => (
              <li
                id={`vibbi-quickpick-opt-${index()}`}
                role="option"
                aria-selected={index() === selected()}
                data-selected={index() === selected() ? "true" : "false"}
                class="vibbi-quickpick-item"
                classList={{ selected: index() === selected() }}
                onMouseEnter={() => setSelected(index())}
                onMouseDown={(e) => {
                  e.preventDefault();
                  props.onAccept(item);
                }}
              >
                <span class="vibbi-quickpick-label">{item.label}</span>
                <Show when={item.description}>
                  <span class="vibbi-quickpick-desc">{item.description}</span>
                </Show>
                <Show when={item.detail}>
                  <span class="vibbi-quickpick-detail">{item.detail}</span>
                </Show>
              </li>
            )}
          </For>
          <Show when={filtered().length === 0}>
            <li class="vibbi-quickpick-empty">No matching results</li>
          </Show>
        </ul>
      </div>
    </div>
  );
}
