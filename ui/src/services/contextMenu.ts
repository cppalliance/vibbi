// Context-menu service: holds the single open menu (its screen position and
// items) in a signal. A right-click handler calls `openContextMenu` with an
// anchor point and a list of items; the ContextMenu component renders it and
// closes on selection, Escape, or an outside click.
import { createSignal } from "solid-js";

// One row in a context menu. A separator has no label and no action.
export interface ContextMenuItem {
  readonly id: string;
  readonly label?: string;
  readonly separator?: boolean;
  readonly disabled?: boolean;
  readonly run?: () => void;
}

// An open context menu anchored at viewport coordinates.
export interface ContextMenuState {
  readonly x: number;
  readonly y: number;
  readonly items: readonly ContextMenuItem[];
}

const [menu, setMenu] = createSignal<ContextMenuState | null>(null);

// The open context menu, or null when none is showing.
export { menu as contextMenu };

// Opens a context menu at the pointer position from `event`. Prevents the
// browser's native menu.
export function openContextMenu(event: MouseEvent, items: readonly ContextMenuItem[]): void {
  event.preventDefault();
  setMenu({ x: event.clientX, y: event.clientY, items });
}

// Closes any open context menu.
export function closeContextMenu(): void {
  setMenu(null);
}
