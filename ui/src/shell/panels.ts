// Dockview content renderers. Dockview is framework-agnostic and drives the DOM
// imperatively, so panel contents are plain DOM built here rather than Solid
// components - this keeps the reactive surface out of the dock, which owns its
// own state. These are placeholders; real editors/terminals arrive in later
// milestones.
import type {
  DockviewApi,
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";

// A minimal placeholder panel: a centered label naming what will eventually
// live here. `params.label` (falling back to the panel id) selects the text.
class PlaceholderPanel implements IContentRenderer {
  private readonly root: HTMLElement;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-panel-placeholder";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    const label =
      typeof params.params?.["label"] === "string"
        ? (params.params["label"] as string)
        : params.api.title ?? params.api.id;
    this.root.textContent = `${label} - placeholder`;
  }
}

// The `createComponent` factory Dockview calls per panel. A single placeholder
// renderer covers every panel name for now.
export function createComponent(): IContentRenderer {
  return new PlaceholderPanel();
}

// Builds the default dock layout: two editor tabs in the center, plus a bottom
// panel group (Terminal / Problems / Output) docked below. Called only when no
// persisted layout exists.
export function buildDefaultLayout(api: DockviewApi): void {
  const editor1 = api.addPanel({
    id: "editor-1",
    component: "placeholder",
    title: "Welcome",
    params: { label: "Editor" },
  });
  api.addPanel({
    id: "editor-2",
    component: "placeholder",
    title: "Untitled-1",
    params: { label: "Editor" },
    position: { referencePanel: editor1.id, direction: "within" },
  });

  const terminal = api.addPanel({
    id: "terminal",
    component: "placeholder",
    title: "Terminal",
    params: { label: "Terminal" },
    position: { referencePanel: editor1.id, direction: "below" },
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

  editor1.api.setActive();
}
