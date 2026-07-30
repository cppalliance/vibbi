// Modal confirmation overlay: a message, an optional detail line, and a
// cancel/confirm button pair. Enter confirms, Esc (or a backdrop click)
// cancels. Shares the overlay chrome with QuickPick/QuickInput so a
// confirmation looks like the rest of the workbench rather than an OS dialog.
import { Show, onMount } from "solid-js";

export interface QuickConfirmProps {
  readonly message: string;
  readonly detail?: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly danger?: boolean;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function QuickConfirm(props: QuickConfirmProps) {
  let confirmEl: HTMLButtonElement | undefined;

  // Focus the confirm button so Enter (its default activation) confirms and the
  // dialog is immediately keyboard-operable.
  onMount(() => confirmEl?.focus());

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      props.onConfirm();
    } else if (event.key === "Escape") {
      event.preventDefault();
      props.onCancel();
    }
  };

  return (
    <div class="vibbi-overlay-backdrop" onMouseDown={() => props.onCancel()}>
      <div
        class="vibbi-confirm"
        role="alertdialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div class="vibbi-confirm-message">{props.message}</div>
        <Show when={props.detail}>
          <div class="vibbi-confirm-detail">{props.detail}</div>
        </Show>
        <div class="vibbi-confirm-actions">
          <button
            type="button"
            class="vibbi-confirm-button"
            onClick={() => props.onCancel()}
          >
            {props.cancelLabel ?? "Cancel"}
          </button>
          <button
            ref={confirmEl}
            type="button"
            class="vibbi-confirm-button primary"
            classList={{ danger: props.danger }}
            onClick={() => props.onConfirm()}
          >
            {props.confirmLabel ?? "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
