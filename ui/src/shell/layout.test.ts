import { describe, expect, it } from "vitest";
import type { SerializedDockview } from "dockview-core";

import { migrateLayoutComponents } from "./layout";

// A minimal serialized-layout stub with just the `panels` map the migration
// reads; cast through unknown since the full SerializedDockview shape is large.
function layoutWithProblems(component: string): SerializedDockview {
  return {
    panels: {
      problems: { id: "problems", contentComponent: component },
    },
  } as unknown as SerializedDockview;
}

describe("migrateLayoutComponents", () => {
  it("upgrades a Problems panel saved as a placeholder to the real component", () => {
    const layout = layoutWithProblems("placeholder");
    migrateLayoutComponents(layout);
    expect(layout.panels["problems"]?.contentComponent).toBe("problems");
  });

  it("leaves a Problems panel already on the real component untouched", () => {
    const layout = layoutWithProblems("problems");
    migrateLayoutComponents(layout);
    expect(layout.panels["problems"]?.contentComponent).toBe("problems");
  });

  it("is a no-op when there is no Problems panel", () => {
    const layout = {
      panels: { "editor:1": { id: "editor:1", contentComponent: "editor" } },
    } as unknown as SerializedDockview;
    migrateLayoutComponents(layout);
    expect(layout.panels["editor:1"]?.contentComponent).toBe("editor");
  });
});
