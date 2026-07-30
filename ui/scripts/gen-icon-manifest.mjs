// Emits src/explorer/iconManifest.ts: the subset of material-icon-theme's lookup
// tables whose ids the tree actually ships a glyph for. Run with
// `node scripts/gen-icon-manifest.mjs`.
//
// The tree only ships the SVGs listed in src/explorer/iconSvgs.ts; any icon id
// outside that set already degrades to the default file/folder glyph. So an
// extension or name whose full-manifest id is not bundled renders as the default
// today, and is dropped here. Every retained entry keeps its exact bundled id.
//
// Consequence: the full manifest also carries thousands of unbundled ids (brand
// icons, compound suffixes like d.ts or test.ts) that render as the default file
// icon today. Dropping them lets a shorter bundled suffix or a bare extension
// win for a few specially named files (index.d.ts -> typescript, gulpfile.js ->
// javascript). That only ever adds a generic glyph where a plain file icon used
// to show; it never removes or changes a glyph that already renders. The
// verification below enforces exactly that: every distinct (bundled) glyph the
// full manifest produces must be produced identically by the curated tables, and
// the script aborts otherwise.
import { generateManifest } from "material-icon-theme";
import { writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";
import { SVG_IDS } from "../src/explorer/iconIds.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, "../src/explorer/iconManifest.ts");

// Builds the committed iconManifest.ts body from the given set of bundled icon
// ids, enforcing the no-loss invariant. Pure: no filesystem or process access,
// so the CLI below and iconManifest.test.ts can share it and get byte-identical
// output. Throws on any lost/changed glyph or broken folder-pair invariant.
export function buildManifest(bundledIds) {
  const bundled = bundledIds instanceof Set ? bundledIds : new Set(bundledIds);

  const manifest = generateManifest({ activeIconPack: "" });
  const fullExt = manifest.fileExtensions ?? {};
  const fullNames = manifest.fileNames ?? {};
  const fullFolders = manifest.folderNames ?? {};
  const fullFoldersOpen = manifest.folderNamesExpanded ?? {};

  const FILE = manifest.file ?? "file";
  const FOLDER = manifest.folder ?? "folder";
  const FOLDER_OPEN = manifest.folderExpanded ?? "folder-open";

  const collapseFile = (id) => (bundled.has(id) ? id : FILE);
  const collapseFolder = (id, open) =>
    bundled.has(id) ? id : open ? FOLDER_OPEN : FOLDER;

  const extResolve = (table, base) => {
    const parts = base.split(".");
    for (let i = 1; i < parts.length; i += 1) {
      const ext = parts.slice(i).join(".");
      const hit = table[ext];
      if (hit) {
        return hit;
      }
    }
    return FILE;
  };

  const fileExtensions = {};
  for (const [ext, id] of Object.entries(fullExt)) {
    const collapsed = collapseFile(id);
    if (collapsed !== FILE) {
      fileExtensions[ext] = collapsed;
    }
  }

  const fileNames = {};
  for (const [name, id] of Object.entries(fullNames)) {
    const collapsed = collapseFile(id);
    if (collapsed !== FILE) {
      fileNames[name] = collapsed;
    }
  }

  // A single folder table keyed by name -> closed id. material-icon-theme always
  // names the open variant `<closed>-open`, and iconSvgs.ts bundles both variants
  // of every folder it ships, so the open id is derived at resolve time instead
  // of duplicating a second table. The assertions below guarantee that invariant
  // holds for every retained entry (open bundled iff closed bundled, open name
  // === closed name), so the derivation never loses an open glyph.
  const folderNames = {};
  for (const [name, id] of Object.entries(fullFolders)) {
    if (!bundled.has(id)) {
      continue;
    }
    const openId = `${id}-open`;
    if (!bundled.has(openId)) {
      throw new Error(`folder ${id} is bundled but ${openId} is not`);
    }
    if (fullFoldersOpen[name] !== openId) {
      throw new Error(`open name mismatch for ${name}: ${fullFoldersOpen[name]}`);
    }
    folderNames[name] = id;
  }
  for (const [name, id] of Object.entries(fullFoldersOpen)) {
    if (bundled.has(id) && !(name in folderNames)) {
      throw new Error(`open folder ${name} bundled but closed variant is not`);
    }
  }
  const deriveOpen = (id) => `${id}-open`;

  const fullFile = (base) => fullNames[base] ?? extResolve(fullExt, base);
  const curatedFile = (base) =>
    fileNames[base] ?? extResolve(fileExtensions, base);

  // No-loss check: whenever the full manifest renders a distinct (bundled)
  // glyph, the curated tables must render the identical glyph. Full defaults may
  // turn into a bundled glyph (additive, allowed) but never the reverse.
  const fails = [];
  const defaults = new Set([FILE, FOLDER, FOLDER_OPEN]);
  const check = (label, got, want) => {
    if (!defaults.has(want) && got !== want) {
      fails.push(`${label}: curated ${got} != full ${want} (lost/changed glyph)`);
    }
  };

  const fileProbes = new Set(["", "noext", "mystery.zzzq"]);
  for (const ext of Object.keys(fullExt)) {
    fileProbes.add(`probe.${ext}`);
    fileProbes.add(ext);
  }
  for (const name of Object.keys(fullNames)) {
    fileProbes.add(name);
  }
  for (const base of fileProbes) {
    check(
      `file:${base}`,
      collapseFile(curatedFile(base)),
      collapseFile(fullFile(base)),
    );
  }

  const folderProbes = new Set([
    ...Object.keys(fullFolders),
    ...Object.keys(fullFoldersOpen),
    "unnamed-dir",
  ]);
  for (const base of folderProbes) {
    const closed = folderNames[base];
    check(
      `folder:${base}`,
      collapseFolder(closed ?? FOLDER, false),
      collapseFolder(fullFolders[base] ?? FOLDER, false),
    );
    check(
      `folder-open:${base}`,
      collapseFolder(closed ? deriveOpen(closed) : FOLDER_OPEN, true),
      collapseFolder(fullFoldersOpen[base] ?? FOLDER_OPEN, true),
    );
  }

  if (fails.length) {
    const detail = fails.slice(0, 20).map((f) => "  " + f).join("\n");
    throw new Error(
      `icon manifest verification failed (${fails.length} mismatches):\n${detail}`,
    );
  }

  const sortObj = (obj) =>
    Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));

  const banner =
    "// GENERATED by scripts/gen-icon-manifest.mjs - do not edit by hand.\n" +
    "// Curated subset of material-icon-theme's lookup tables: only the names and\n" +
    "// extensions whose icon id the app actually bundles in iconSvgs.ts. Run\n" +
    "// `node scripts/gen-icon-manifest.mjs` to regenerate after editing iconSvgs.ts.\n";

  const body =
    banner +
    "\n" +
    `export const file = ${JSON.stringify(FILE)};\n` +
    `export const folder = ${JSON.stringify(FOLDER)};\n` +
    `export const folderExpanded = ${JSON.stringify(FOLDER_OPEN)};\n\n` +
    `export const fileExtensions: Readonly<Record<string, string>> = ${JSON.stringify(sortObj(fileExtensions), null, 2)};\n\n` +
    `export const fileNames: Readonly<Record<string, string>> = ${JSON.stringify(sortObj(fileNames), null, 2)};\n\n` +
    `export const folderNames: Readonly<Record<string, string>> = ${JSON.stringify(sortObj(folderNames), null, 2)};\n`;

  return {
    body,
    stats: {
      fileExtensions: Object.keys(fileExtensions).length,
      fileNames: Object.keys(fileNames).length,
      folderNames: Object.keys(folderNames).length,
      bytes: body.length,
    },
  };
}

function main() {
  const { body, stats } = buildManifest(new Set(SVG_IDS));
  writeFileSync(outPath, body);
  console.log(
    `wrote ${outPath}\n` +
      `  fileExtensions: ${stats.fileExtensions}\n` +
      `  fileNames: ${stats.fileNames}\n` +
      `  folderNames: ${stats.folderNames}\n` +
      `  bytes: ${stats.bytes}`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
