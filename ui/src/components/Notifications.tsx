// Toast host: renders the active notifications as a stacked column in the
// bottom-right, each with its level styling, an optional action button, and a
// manual dismiss. Auto-dismiss timing lives in the service; this is a pure view.
import { For, Show } from "solid-js";

import { dismiss, notifications } from "../services/notifications";

export function Notifications() {
  return (
    <div class="vibbi-toasts" role="region" aria-label="Notifications">
      <For each={notifications()}>
        {(toast) => (
          <div
            class="vibbi-toast"
            classList={{ [`level-${toast.level}`]: true }}
            role={toast.level === "error" ? "alert" : "status"}
          >
            <span class="vibbi-toast-message">{toast.message}</span>
            <div class="vibbi-toast-actions">
              <Show when={toast.action}>
                {(action) => (
                  <button
                    type="button"
                    class="vibbi-toast-action"
                    onClick={() => {
                      action().run();
                      dismiss(toast.id);
                    }}
                  >
                    {action().label}
                  </button>
                )}
              </Show>
              <button
                type="button"
                class="vibbi-toast-close"
                aria-label="Dismiss"
                onClick={() => dismiss(toast.id)}
              >
                {"\u2715"}
              </button>
            </div>
          </div>
        )}
      </For>
    </div>
  );
}
