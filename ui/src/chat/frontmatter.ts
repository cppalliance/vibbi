// Parses a Markdown file's leading YAML frontmatter (the `--- ... ---` block at
// the very top) into key/value fields, so the document preview can show it as a
// small metadata table - the way GitHub renders frontmatter - instead of letting
// a `key: value` line followed by `---` become a giant setext heading.
//
// This is a deliberately small parser, not a full YAML engine: it reads the
// top-level `key: value` scalar lines that a metadata table displays, folding
// indented continuation lines into the previous value. Anything it cannot read
// as a field is ignored for the table. Pure (no DOM), so it is unit testable.

export interface FrontmatterField {
  readonly key: string;
  readonly value: string;
}

export interface ParsedFrontmatter {
  // The parsed fields, empty when the source has no frontmatter.
  readonly fields: readonly FrontmatterField[];
  // The Markdown body with any frontmatter block removed.
  readonly body: string;
}

// Splits `source` into its frontmatter fields and the remaining body. When the
// source does not open with a `---` frontmatter fence (or the fenced block holds
// no readable field), the whole source is returned as the body with no fields.
export function parseFrontmatter(source: string): ParsedFrontmatter {
  // The opening fence must be the very first thing in the file.
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!match || match.index !== 0) {
    return { fields: [], body: source };
  }
  const fields = parseFields(match[1] ?? "");
  // A block with no readable field (e.g. a stray `---` thematic break at the
  // top) is not treated as frontmatter; leave the source untouched.
  if (fields.length === 0) {
    return { fields: [], body: source };
  }
  return { fields, body: source.slice(match[0].length) };
}

// Reads `key: value` lines from a frontmatter block, folding an indented
// continuation line into the preceding field's value.
function parseFields(block: string): FrontmatterField[] {
  const fields: { key: string; value: string }[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (line.trim() === "") {
      continue;
    }
    const keyValue = /^([A-Za-z0-9_.-]+):[ \t]*(.*)$/.exec(line);
    if (keyValue) {
      fields.push({ key: keyValue[1] ?? "", value: (keyValue[2] ?? "").trim() });
      continue;
    }
    // An indented line continues the previous field's value (folded scalar).
    const previous = fields.at(-1);
    if (previous && /^[ \t]/.test(line)) {
      const extra = line.trim();
      previous.value = previous.value === "" ? extra : `${previous.value} ${extra}`;
    }
  }
  return fields;
}
