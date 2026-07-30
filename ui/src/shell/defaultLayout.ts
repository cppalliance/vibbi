// Builds the default dock layout used on a first run (no persisted layout). Kept
// separate from the panel renderers (panels.ts) so each file has one concern:
// this module constructs the initial arrangement, panels.ts renders panels.
import type { DockviewApi } from "dockview-core";

import { openDocument } from "../services/editor";
import { addSidebarPanel } from "./sidebarPanel";

// Builds the default dock layout: the Primary Side Bar docked to the left, a
// couple of sample editor tabs in the center, plus a bottom panel group
// (Terminal / Problems / Output) docked below. Called only when no persisted
// layout exists.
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

  // Dock the side bar to the left of everything, then focus the editor so the
  // side bar is present but the editor keeps the initial focus.
  addSidebarPanel(api);

  api.getPanel(editorPanelId)?.api.setActive();
}
