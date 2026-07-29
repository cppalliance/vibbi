// Notification service: a small reactive store of active toasts plus the
// functions that raise and dismiss them. The store is a single signal holding
// an array; the Toaster component renders it. Auto-dismiss timers live here so
// the UI component stays a pure view of the list.
import { createSignal } from "solid-js";

export type NotificationLevel = "info" | "warning" | "error";

// An optional action rendered as a button on the toast.
export interface NotificationAction {
  readonly label: string;
  readonly run: () => void;
}

// A live notification. `id` is unique per raised toast.
export interface Notification {
  readonly id: number;
  readonly level: NotificationLevel;
  readonly message: string;
  readonly action?: NotificationAction;
}

// Options accepted when raising a notification.
export interface NotifyOptions {
  readonly action?: NotificationAction;
  // Milliseconds before auto-dismiss. 0 (or negative) means it stays until the
  // user dismisses it. Defaults per level: info/warning auto-dismiss, error stays.
  readonly timeout?: number;
}

const DEFAULT_TIMEOUT: Record<NotificationLevel, number> = {
  info: 4000,
  warning: 6000,
  error: 0,
};

const [notifications, setNotifications] = createSignal<Notification[]>([]);
const timers = new Map<number, ReturnType<typeof setTimeout>>();
let nextId = 1;

// The current list of active notifications, oldest first.
export { notifications };

// Removes a notification by id and clears any pending auto-dismiss timer.
export function dismiss(id: number): void {
  const timer = timers.get(id);
  if (timer !== undefined) {
    clearTimeout(timer);
    timers.delete(id);
  }
  setNotifications((list) => list.filter((n) => n.id !== id));
}

// Raises a notification and returns its id. Schedules auto-dismiss when the
// resolved timeout is positive.
export function notify(
  level: NotificationLevel,
  message: string,
  options: NotifyOptions = {},
): number {
  const id = nextId++;
  const entry: Notification = { id, level, message, action: options.action };
  setNotifications((list) => [...list, entry]);

  const timeout = options.timeout ?? DEFAULT_TIMEOUT[level];
  if (timeout > 0) {
    timers.set(
      id,
      setTimeout(() => dismiss(id), timeout),
    );
  }
  return id;
}

// Convenience wrappers per level.
export const notifyInfo = (message: string, options?: NotifyOptions): number =>
  notify("info", message, options);
export const notifyWarning = (message: string, options?: NotifyOptions): number =>
  notify("warning", message, options);
export const notifyError = (message: string, options?: NotifyOptions): number =>
  notify("error", message, options);
