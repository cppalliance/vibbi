// Builds the default dock layout used on a first run (no persisted layout). Kept
// separate from the panel renderers (panels.ts) so each file has one concern:
// this module constructs the initial arrangement, panels.ts renders panels.
import type { DockviewApi } from "dockview-core";

import { openDocument } from "../services/editor";
import { addSidebarPanel } from "./sidebarPanel";

// The first chat tab's panel id (the `chat-<n>` convention owned by
// services/chat.ts) and its initial docked width in CSS pixels. Duplicated here
// rather than imported to avoid a defaultLayout -> chat -> dock -> defaultLayout
// import cycle (dock.ts already imports buildDefaultLayout).
const FIRST_CHAT_PANEL_ID = "chat-1";
const CHAT_INITIAL_WIDTH = 360;

// Builds the default dock layout: the Primary Side Bar docked to the left,
// sample editor tabs in the center over a bottom panel group (Terminal /
// Problems / Output), and a single chat tab docked to the right. Called only
// when no persisted layout exists (a fresh run); restored layouts are handled
// by the reconcile step in Dock.tsx, not here.
export function buildDefaultLayout(api: DockviewApi): void {
  const welcome = openDocument({
    title: "welcome.md",
    languageId: "markdown",
    content: [
      "# Welcome to vibbi",
      "",
      "An in-memory sample buffer. Open more from Go to File (Ctrl+P),",
      "create one with New File (Ctrl+N), and search inside with Ctrl+F.",
      "",
    ].join("\n"),
  });
  openDocument({
    title: "main.rs",
    languageId: "rust",
    content: [
      "fn main() {",
      '    println!("hello from vibbi");',
      "}",
      "",
    ].join("\n"),
  });

  const editorPanelId = `editor:${welcome.id}`;
  const terminal = api.addPanel({
    id: "terminal",
    component: "terminal",
    title: "Terminal",
    position: { referencePanel: editorPanelId, direction: "below" },
  });
  api.addPanel({
    id: "problems",
    component: "placeholder",
    title: "Problems",
    params: { label: "Problems" },
    position: { referencePanel: terminal.id, direction: "within" },
  });
  api.addPanel({
    id: "output",
    component: "placeholder",
    title: "Output",
    params: { label: "Output" },
    position: { referencePanel: terminal.id, direction: "within" },
  });

  // Dock the side bar to the left of everything and one chat tab to the right,
  // giving the fresh-run three columns (sidebar | editors + bottom panel | chat)
  // that match Cursor. `direction: "right"` with no reference is dockview's
  // AbsolutePosition form, so the chat becomes a full-height right column
  // alongside the editor/bottom-panel center, not a tab inside either.
  addSidebarPanel(api);

  api.addPanel({
    id: FIRST_CHAT_PANEL_ID,
    component: "chat",
    title: "Agent",
    initialWidth: CHAT_INITIAL_WIDTH,
    position: { direction: "right" },
  });

  // Focus the editor last so both flank panels are present but the user lands
  // in code, not the chat.
  api.getPanel(editorPanelId)?.api.setActive();
}
