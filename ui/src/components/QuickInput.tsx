// Generic single-line text prompt overlay. Enter resolves with the typed value,
// Esc cancels (resolves undefined). Shares the overlay chrome with QuickPick.
import { Show, onMount } from "solid-js";
import { createSignal } from "solid-js";

export interface QuickInputProps {
  readonly placeholder?: string;
  readonly prompt?: string;
  readonly initialValue?: string;
  readonly onAccept: (value: string) => void;
  readonly onCancel: () => void;
}

export function QuickInput(props: QuickInputProps) {
  const [value, setValue] = createSignal(props.initialValue ?? "");
  let inputEl: HTMLInputElement | undefined;

  onMount(() => {
    inputEl?.focus();
    inputEl?.select();
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      props.onAccept(value());
    } else if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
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
        <Show when={props.prompt}>
          <div class="vibbi-quickinput-prompt">{props.prompt}</div>
        </Show>
        <input
          ref={inputEl}
          class="vibbi-quickpick-input"
          type="text"
          placeholder={props.placeholder ?? ""}
          value={value()}
          onInput={(e) => setValue(e.currentTarget.value)}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  );
}
