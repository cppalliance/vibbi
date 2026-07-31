// F6 / Shift+F6 cross-part focus navigation, cycling keyboard focus between the
// workbench's major regions (side bar, editor, bottom panel, agent) like VS
// Code. The cycle order and "next available part" choice is a pure, tested
// function; the focusing itself talks to the dock. Unavailable parts (a hidden
// side bar, no open editor, no bottom panel, no agent) are skipped.
import type { DockviewApi } from "dockview-core";

import { focusSidebar, getDockApi } from "./dock";
import { activeEditorView } from "./editor";
import { isChatPanelId, isTerminalPanelId } from "./panelKind";
import { SIDEBAR_PANEL_ID } from "../shell/sidebarPanel";
import { sideBarOpen } from "./workbench";

// The index of the next available part from `current`, stepping by `step`
// (+1 next, -1 previous) and wrapping, or null when no part is available.
// `available[i]` says whether part `i` can take focus right now.
export function nextAvailableIndex(
  current: number,
  available: readonly boolean[],
  step: 1 | -1,
): number | null {
  const count = available.length;
  for (let hop = 1; hop <= count; hop += 1) {
    const index = (((current + step * hop) % count) + count) % count;
    if (available[index]) {
      return index;
    }
  }
  return null;
}

// The last part focused via F6, so a repeated press advances from where it left
// off (VS Code behavior) rather than always starting from the same region.
let currentPart = -1;

// The first bottom-group panel present (terminal, problems, or output), or
// undefined when none is open.
function bottomPanelId(api: DockviewApi): string | undefined {
  for (const id of ["terminal", "problems", "output"]) {
    if (api.getPanel(id)) {
      return id;
    }
  }
  return api.panels.find((panel) => isTerminalPanelId(panel.id))?.id;
}

// The id of an agent/chat panel, or undefined when none is open.
function chatPanelId(api: DockviewApi): string | undefined {
  return api.panels.find((panel) => isChatPanelId(panel.id))?.id;
}

// One focusable part: whether it can currently take focus, and how to focus it.
interface Part {
  readonly available: boolean;
  readonly focus: () => void;
}

// The parts in cycle order for the current dock state.
function buildParts(api: DockviewApi): Part[] {
  const editorView = activeEditorView();
  const bottom = bottomPanelId(api);
  const chat = chatPanelId(api);
  return [
    {
      available: api.getPanel(SIDEBAR_PANEL_ID) !== undefined && sideBarOpen(),
      focus: () => focusSidebar(),
    },
    { available: editorView !== null, focus: () => editorView?.focus() },
    {
      available: bottom !== undefined,
      focus: () => {
        if (bottom) {
          api.getPanel(bottom)?.api.setActive();
        }
      },
    },
    {
      available: chat !== undefined,
      focus: () => {
        if (chat) {
          api.getPanel(chat)?.api.setActive();
        }
      },
    },
  ];
}

// Moves focus to the next (`step: 1`) or previous (`step: -1`) available part,
// skipping unavailable ones. No-op when the dock is not mounted or nothing can
// take focus.
export function focusPart(step: 1 | -1): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const parts = buildParts(api);
  const index = nextAvailableIndex(
    currentPart,
    parts.map((part) => part.available),
    step,
  );
  if (index === null) {
    return;
  }
  currentPart = index;
  parts[index]?.focus();
}
