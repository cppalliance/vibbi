import { tags as t } from "@lezer/highlight";
import { describe, expect, it } from "vitest";

import { anysphereSyntax, colorForTag, highlightSpec } from "./theme";

// These assert the Cursor Dark Anysphere syntax colours are wired to the right
// lezer tags. They run without a DOM: `highlightSpec` and `colorForTag` are
// pure data over the tag objects, so a colour drift fails the build here rather
// than silently shipping the wrong palette.
describe("anysphere syntax palette", () => {
  it("pins the plan's canonical hex values", () => {
    expect(anysphereSyntax.string).toBe("#A8CC7C");
    expect(anysphereSyntax.function).toBe("#EBC88D");
    expect(anysphereSyntax.variable).toBe("#EFB080");
    expect(anysphereSyntax.number).toBe("#F8C762");
    expect(anysphereSyntax.type).toBe("#82D2CE");
    expect(anysphereSyntax.keyword).toBe("#AAA0FA");
    expect(anysphereSyntax.punctuation).toBe("#D6D6DD");
  });
});

describe("colorForTag", () => {
  it("maps representative tags to their Anysphere colour", () => {
    const cases: Array<[import("@lezer/highlight").Tag, string]> = [
      [t.string, "#A8CC7C"],
      [t.function(t.variableName), "#EBC88D"],
      [t.number, "#F8C762"],
      [t.typeName, "#82D2CE"],
      [t.keyword, "#AAA0FA"],
      [t.definition(t.variableName), "#EFB080"],
      [t.punctuation, "#D6D6DD"],
    ];
    for (const [tag, expected] of cases) {
      expect(colorForTag(tag)).toBe(expected);
    }
  });

  it("returns undefined for a tag the theme does not style", () => {
    expect(colorForTag(t.docComment)).toBeUndefined();
  });
});

describe("highlightSpec", () => {
  it("assigns a colour to every entry", () => {
    expect(highlightSpec.length).toBeGreaterThan(0);
    for (const style of highlightSpec) {
      expect(typeof style.color).toBe("string");
    }
  });
});
