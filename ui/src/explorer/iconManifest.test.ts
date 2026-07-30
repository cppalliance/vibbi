import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildManifest } from "../../scripts/gen-icon-manifest.mjs";
import { SVG_IDS } from "./iconIds.mjs";
import { SVGS } from "./iconSvgs";

// Ties the committed iconManifest.ts to the icons the app actually bundles. The
// generator is fragile in two ways this suite closes: the manifest can drift
// from iconSvgs.ts if a dev edits SVGs without rerunning it, and the generator's
// node-readable id source (iconIds.mjs) can drift from the real SVGS map. Both
// are deterministic, DOM-free string comparisons.
describe("icon manifest generation", () => {
  it("keeps iconIds.mjs in sync with the bundled SVGS map", () => {
    const fromMap = [...Object.keys(SVGS)].sort();
    const fromList = [...SVG_IDS].sort();
    expect(fromList).toEqual(fromMap);
  });

  it("matches a fresh regeneration from iconSvgs.ts", () => {
    const committed = readFileSync(
      fileURLToPath(new URL("./iconManifest.ts", import.meta.url)),
      "utf8",
    );
    const { body } = buildManifest(new Set(SVG_IDS));
    expect(
      body,
      "iconManifest.ts is stale; rerun `node scripts/gen-icon-manifest.mjs`",
    ).toBe(committed);
  });
});
