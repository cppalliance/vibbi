import { tags as t } from "@lezer/highlight";
import { describe, expect, it } from "vitest";

import { anysphereSyntax, colorForTag, highlightSpec } from "./theme";

// These assert the Cursor Dark Anysphere syntax colours are wired to the right
// lezer tags. They run without a DOM: `highlightSpec` and `colorForTag` are
// pure data over the tag objects, so a colour drift fails the build here rather
// than silently shipping the wrong palette.
describe("anysphere syntax palette", () => {
  it("pins the real Cursor Dark Anysphere hex values", () => {
    expect(anysphereSyntax.string).toBe("#E394DC");
    expect(anysphereSyntax.function).toBe("#EBC88D");
    expect(anysphereSyntax.variable).toBe("#D6D6DD");
    expect(anysphereSyntax.number).toBe("#EBC88D");
    expect(anysphereSyntax.type).toBe("#EFB080");
    expect(anysphereSyntax.keyword).toBe("#83D6C5");
    expect(anysphereSyntax.property).toBe("#AA9BF5");
    expect(anysphereSyntax.punctuation).toBe("#D6D6DD");
  });
});

describe("colorForTag", () => {
  it("maps representative tags to their Anysphere colour", () => {
    const cases: Array<[import("@lezer/highlight").Tag, string]> = [
      [t.string, "#E394DC"],
      [t.function(t.variableName), "#EBC88D"],
      [t.number, "#EBC88D"],
      [t.typeName, "#EFB080"],
      [t.keyword, "#83D6C5"],
      [t.definition(t.variableName), "#D6D6DD"],
      [t.propertyName, "#AA9BF5"],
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
