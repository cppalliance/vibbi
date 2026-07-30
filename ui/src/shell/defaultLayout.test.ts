// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DockviewApi } from "dockview-core";

// The subset of an added panel's options the fresh-run composition asserts on.
// buildDefaultLayout passes more (title, params); the recorder keeps whatever it
// is handed, and the tests read only these fields.
interface AddPanelCall {
  readonly id: string;
  readonly component: string;
  readonly initialWidth?: number;
  readonly position?: {
    readonly direction?: string;
    readonly referencePanel?: string;
    readonly referenceGroup?: string;
  };
}

// A group as the recorder models it: an id, the panel handles it holds, and the
// header/api surface the side-bar configuration touches (hide header, lock,
// min-width constraint). Only the fields the code under test reads are present.
interface FakeGroup {
  readonly id: string;
  readonly panels: FakePanel[];
  locked: boolean;
  readonly header: { hidden: boolean };
  readonly api: {
    setConstraints: (constraints: { minimumWidth?: number }) => void;
    setVisible: (visible: boolean) => void;
    setSize: (size: { width?: number; height?: number }) => void;
  };
}

// A live handle dockview would return from addPanel/getPanel: enough of the api
// surface (id + setActive) for buildDefaultLayout to focus the editor, plus the
// owning group so the editor-group targeting can read `panel.group`.
interface FakePanel {
  readonly id: string;
  readonly api: { setActive: () => void };
  readonly group: FakeGroup;
}

interface RecordingDock {
  readonly api: DockviewApi;
  readonly calls: readonly AddPanelCall[];
  readonly activated: readonly string[];
}

// A recording stand-in for DockviewApi: it captures every addPanel spec and the
// id of every panel that gets setActive, and models just enough grouping for
// the editor-group targeting (`api.groups`, `panel.group`) to work, so the
// fresh-run composition can be asserted without a real dock. Cast through
// unknown because a full DockviewApi is impractical to implement and only this
// subset is exercised (the same pattern SolidPanel.test.ts uses).
function createRecordingDock(): RecordingDock {
  const calls: AddPanelCall[] = [];
  const activated: string[] = [];
  const panels = new Map<string, FakePanel>();
  const groups: FakeGroup[] = [];
  let groupSeq = 0;

  // Resolves the group a new panel joins: the referenced panel/group when the
  // add is `within`, otherwise a freshly created group (matching how dockview
  // splits create a new group for any non-`within` direction).
  const resolveGroup = (options: AddPanelCall): FakeGroup => {
    const position = options.position;
    if (position?.direction === "within") {
      if (position.referencePanel) {
        const ref = panels.get(position.referencePanel);
        if (ref) {
          return ref.group;
        }
      }
      if (position.referenceGroup) {
        const ref = groups.find((group) => group.id === position.referenceGroup);
        if (ref) {
          return ref;
        }
      }
    }
    const group: FakeGroup = {
      id: `group-${groupSeq++}`,
      panels: [],
      locked: false,
      header: { hidden: false },
      api: {
        setConstraints: (): void => {},
        setVisible: (): void => {},
        setSize: (): void => {},
      },
    };
    groups.push(group);
    return group;
  };

  const fake = {
    get groups(): FakeGroup[] {
      return groups;
    },
    addPanel(options: AddPanelCall): FakePanel {
      calls.push(options);
      const group = resolveGroup(options);
      const panel: FakePanel = {
        id: options.id,
        api: {
          setActive: (): void => {
            activated.push(options.id);
          },
        },
        group,
      };
      group.panels.push(panel);
      panels.set(options.id, panel);
      return panel;
    },
    getPanel(id: string): FakePanel | undefined {
      return panels.get(id);
    },
  };
  return { api: fake as unknown as DockviewApi, calls, activated };
}

let dock: RecordingDock;

beforeEach(async () => {
  // Reset modules so the editor service's document store and panel maps start
  // empty, and so setDockApi patches the same dock module the editor service
  // reads through getDockApi (openDocument docks via the live handle, not the
  // argument to buildDefaultLayout).
  vi.resetModules();
  dock = createRecordingDock();
  const { setDockApi } = await import("../services/dock");
  const { buildDefaultLayout } = await import("./defaultLayout");
  setDockApi(dock.api);
  buildDefaultLayout(dock.api);
});

describe("buildDefaultLayout fresh-run composition", () => {
  it("docks the Primary Side Bar to the left", () => {
    const sidebar = dock.calls.find((call) => call.id === "sidebar");
    expect(sidebar?.component).toBe("sidebar");
    expect(sidebar?.position?.direction).toBe("left");
  });

  it("opens at least one editor tab in the center", () => {
    const editors = dock.calls.filter((call) => call.id.startsWith("editor:"));
    expect(editors.length).toBeGreaterThan(0);
    expect(editors[0]?.component).toBe("editor");
  });

  it("keeps the bottom panel group (terminal, problems, output)", () => {
    const ids = dock.calls.map((call) => call.id);
    expect(ids).toContain("terminal");
    expect(ids).toContain("problems");
    expect(ids).toContain("output");
    // Problems and Output are docked as tabs within the terminal's group, so
    // the three share one bottom panel below the editor.
    expect(dock.calls.find((c) => c.id === "problems")?.position?.direction).toBe(
      "within",
    );
    expect(dock.calls.find((c) => c.id === "output")?.position?.direction).toBe(
      "within",
    );
  });

  it("docks one chat tab (chat-1) to the right at 360px", () => {
    const chat = dock.calls.find((call) => call.id === "chat-1");
    expect(chat?.component).toBe("chat");
    expect(chat?.initialWidth).toBe(360);
    expect(chat?.position?.direction).toBe("right");
  });

  it("leaves the editor active, not the chat", () => {
    const editorId = dock.calls.find((call) => call.id.startsWith("editor:"))?.id;
    expect(editorId).toBeDefined();
    expect(dock.activated).toContain(editorId);
    expect(dock.activated).not.toContain("chat-1");
  });
});
