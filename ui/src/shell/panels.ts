// Dockview content renderers. Dockview is framework-agnostic and drives the DOM
// imperatively, so panel contents are plain DOM built here rather than Solid
// components - this keeps the reactive surface out of the dock, which owns its
// own state. Editor panels host a live CodeMirror view; the terminal/problems/
// output panels are still placeholders (their own later milestones).
import type {
  DockviewApi,
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { EditorView } from "@codemirror/view";

import { createBrowserPanel } from "../browser/panel";
import { createChatPanel } from "../chat/panel";
import { createTerminalPanel } from "../terminal/panel";
import { createEditorView } from "../editor/editorView";
import { DEFAULT_LANGUAGE, type LanguageId } from "../editor/language";
import {
  documents,
  openDocument,
  registerEditorView,
  resolvePanelDocument,
  tabTitle,
  unregisterEditorView,
  type EditorPanelParams,
} from "../services/editor";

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

// An editor tab: hosts one CodeMirror `EditorView` bound to a document in the
// shared model. The view is created on init and destroyed on dispose, so
// closing the tab releases the editor with no leak. The panel resolves its
// document from the persisted params, recreating an empty buffer if a reload
// emptied the in-memory model.
class EditorPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private view: EditorView | null = null;
  private docId: string | null = null;

  constructor() {
    this.root = document.createElement("div");
    this.root.className = "vibbi-editor-panel";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(params: GroupPanelPartInitParameters): void {
    const panelParams = readEditorParams(params);
    const doc = resolvePanelDocument(params.api.id, panelParams);
    const panelApi = params.api;
    this.docId = doc.id;
    this.view = createEditorView(this.root, doc, {
      onChange: (content) => {
        documents.updateContent(doc.id, content);
        // Reflect the dirty state in the tab title as the user types.
        panelApi.setTitle(tabTitle(doc.id));
      },
    });
    // Publish the live view so a search result can scroll it into position.
    registerEditorView(doc.id, this.view);
  }

  dispose(): void {
    if (this.docId) {
      unregisterEditorView(this.docId);
      this.docId = null;
    }
    this.view?.destroy();
    this.view = null;
  }
}

// Reads an editor panel's params, tolerating a restored panel whose params are
// incomplete by filling a fresh doc id and sensible defaults.
function readEditorParams(params: GroupPanelPartInitParameters): EditorPanelParams {
  const raw = params.params ?? {};
  const docId = typeof raw["docId"] === "string" ? (raw["docId"] as string) : "";
  const languageId =
    typeof raw["languageId"] === "string"
      ? (raw["languageId"] as LanguageId)
      : DEFAULT_LANGUAGE;
  const title =
    typeof raw["title"] === "string"
      ? (raw["title"] as string)
      : params.api.title ?? params.api.id;
  return { docId, languageId, title };
}

// The `createComponent` factory Dockview calls per panel, dispatching on the
// component name registered in `addPanel`.
export function createComponent(options: { name: string }): IContentRenderer {
  if (options.name === "editor") {
    return new EditorPanel();
  }
  if (options.name === "browser") {
    return createBrowserPanel();
  }
  if (options.name === "terminal") {
    return createTerminalPanel();
  }
  if (options.name === "chat") {
    return createChatPanel();
  }
  return new PlaceholderPanel();
}

// Builds the default dock layout: a couple of sample editor tabs in the center,
// plus a bottom panel group (Terminal / Problems / Output) docked below. Called
// only when no persisted layout exists.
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

  api.getPanel(editorPanelId)?.api.setActive();
}
