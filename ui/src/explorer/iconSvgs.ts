// The rendered side of the file-tree icons: a curated, offline-bundled subset of
// material-icon-theme's SVGs. `icons.ts` decides *which* icon id an entry gets
// from the full manifest (1300+ extensions); this module holds the actual SVG
// markup for the common developer file/folder types and resolves an id to it,
// falling back to the default file/folder icon when an id is outside the subset.
//
// Why a subset, not the whole set: material-icon-theme ships ~1250 SVGs. Bundling
// every one (as separate emitted assets or one giant inlined blob) is
// disproportionate for this slice, so we import a hand-picked ~90 by raw SVG text
// straight from the installed package. Each `?raw` import makes Vite inline that
// one file's markup into the JS bundle, so the icons are fully offline (no CDN,
// no runtime fetch) and keep their built-in material colors. An id we did not
// bundle degrades gracefully to the plain file/folder glyph. Extending coverage
// later is just adding more imports here - the mapping in `icons.ts` already
// knows every type.
import {
  DEFAULT_FILE_ICON,
  DEFAULT_FOLDER_ICON,
  DEFAULT_FOLDER_OPEN_ICON,
} from "./icons";

import file from "material-icon-theme/icons/file.svg?raw";
import typescript from "material-icon-theme/icons/typescript.svg?raw";
import reactTs from "material-icon-theme/icons/react_ts.svg?raw";
import javascript from "material-icon-theme/icons/javascript.svg?raw";
import react from "material-icon-theme/icons/react.svg?raw";
import json from "material-icon-theme/icons/json.svg?raw";
import markdown from "material-icon-theme/icons/markdown.svg?raw";
import rust from "material-icon-theme/icons/rust.svg?raw";
import python from "material-icon-theme/icons/python.svg?raw";
import html from "material-icon-theme/icons/html.svg?raw";
import css from "material-icon-theme/icons/css.svg?raw";
import sass from "material-icon-theme/icons/sass.svg?raw";
import less from "material-icon-theme/icons/less.svg?raw";
import yaml from "material-icon-theme/icons/yaml.svg?raw";
import toml from "material-icon-theme/icons/toml.svg?raw";
import xml from "material-icon-theme/icons/xml.svg?raw";
import svg from "material-icon-theme/icons/svg.svg?raw";
import image from "material-icon-theme/icons/image.svg?raw";
import go from "material-icon-theme/icons/go.svg?raw";
import java from "material-icon-theme/icons/java.svg?raw";
import ruby from "material-icon-theme/icons/ruby.svg?raw";
import php from "material-icon-theme/icons/php.svg?raw";
import vue from "material-icon-theme/icons/vue.svg?raw";
import svelte from "material-icon-theme/icons/svelte.svg?raw";
import database from "material-icon-theme/icons/database.svg?raw";
import pdf from "material-icon-theme/icons/pdf.svg?raw";
import zip from "material-icon-theme/icons/zip.svg?raw";
import lock from "material-icon-theme/icons/lock.svg?raw";
import console_ from "material-icon-theme/icons/console.svg?raw";
import c from "material-icon-theme/icons/c.svg?raw";
import h from "material-icon-theme/icons/h.svg?raw";
import cpp from "material-icon-theme/icons/cpp.svg?raw";
import hpp from "material-icon-theme/icons/hpp.svg?raw";
import csharp from "material-icon-theme/icons/csharp.svg?raw";
import kotlin from "material-icon-theme/icons/kotlin.svg?raw";
import swift from "material-icon-theme/icons/swift.svg?raw";
import dart from "material-icon-theme/icons/dart.svg?raw";
import lua from "material-icon-theme/icons/lua.svg?raw";
import r from "material-icon-theme/icons/r.svg?raw";
import elixir from "material-icon-theme/icons/elixir.svg?raw";
import clojure from "material-icon-theme/icons/clojure.svg?raw";
import document from "material-icon-theme/icons/document.svg?raw";
import tune from "material-icon-theme/icons/tune.svg?raw";
import settings from "material-icon-theme/icons/settings.svg?raw";
import webassembly from "material-icon-theme/icons/webassembly.svg?raw";
import nodejs from "material-icon-theme/icons/nodejs.svg?raw";
import tsconfig from "material-icon-theme/icons/tsconfig.svg?raw";
import git from "material-icon-theme/icons/git.svg?raw";
import docker from "material-icon-theme/icons/docker.svg?raw";
import license from "material-icon-theme/icons/license.svg?raw";
import readme from "material-icon-theme/icons/readme.svg?raw";
import npm from "material-icon-theme/icons/npm.svg?raw";
import editorconfig from "material-icon-theme/icons/editorconfig.svg?raw";
import vite from "material-icon-theme/icons/vite.svg?raw";
import makefile from "material-icon-theme/icons/makefile.svg?raw";

import folder from "material-icon-theme/icons/folder.svg?raw";
import folderOpen from "material-icon-theme/icons/folder-open.svg?raw";
import folderSrc from "material-icon-theme/icons/folder-src.svg?raw";
import folderSrcOpen from "material-icon-theme/icons/folder-src-open.svg?raw";
import folderDist from "material-icon-theme/icons/folder-dist.svg?raw";
import folderDistOpen from "material-icon-theme/icons/folder-dist-open.svg?raw";
import folderTest from "material-icon-theme/icons/folder-test.svg?raw";
import folderTestOpen from "material-icon-theme/icons/folder-test-open.svg?raw";
import folderNode from "material-icon-theme/icons/folder-node.svg?raw";
import folderNodeOpen from "material-icon-theme/icons/folder-node-open.svg?raw";
import folderGit from "material-icon-theme/icons/folder-git.svg?raw";
import folderGitOpen from "material-icon-theme/icons/folder-git-open.svg?raw";
import folderGithub from "material-icon-theme/icons/folder-github.svg?raw";
import folderGithubOpen from "material-icon-theme/icons/folder-github-open.svg?raw";
import folderVscode from "material-icon-theme/icons/folder-vscode.svg?raw";
import folderVscodeOpen from "material-icon-theme/icons/folder-vscode-open.svg?raw";
import folderPublic from "material-icon-theme/icons/folder-public.svg?raw";
import folderPublicOpen from "material-icon-theme/icons/folder-public-open.svg?raw";
import folderImages from "material-icon-theme/icons/folder-images.svg?raw";
import folderImagesOpen from "material-icon-theme/icons/folder-images-open.svg?raw";
import folderResource from "material-icon-theme/icons/folder-resource.svg?raw";
import folderResourceOpen from "material-icon-theme/icons/folder-resource-open.svg?raw";
import folderComponents from "material-icon-theme/icons/folder-components.svg?raw";
import folderComponentsOpen from "material-icon-theme/icons/folder-components-open.svg?raw";
import folderConfig from "material-icon-theme/icons/folder-config.svg?raw";
import folderConfigOpen from "material-icon-theme/icons/folder-config-open.svg?raw";
import folderDocs from "material-icon-theme/icons/folder-docs.svg?raw";
import folderDocsOpen from "material-icon-theme/icons/folder-docs-open.svg?raw";
import folderTarget from "material-icon-theme/icons/folder-target.svg?raw";
import folderTargetOpen from "material-icon-theme/icons/folder-target-open.svg?raw";
import folderCss from "material-icon-theme/icons/folder-css.svg?raw";
import folderCssOpen from "material-icon-theme/icons/folder-css-open.svg?raw";
import folderScripts from "material-icon-theme/icons/folder-scripts.svg?raw";
import folderScriptsOpen from "material-icon-theme/icons/folder-scripts-open.svg?raw";
import folderLib from "material-icon-theme/icons/folder-lib.svg?raw";
import folderLibOpen from "material-icon-theme/icons/folder-lib-open.svg?raw";
import folderUi from "material-icon-theme/icons/folder-ui.svg?raw";
import folderUiOpen from "material-icon-theme/icons/folder-ui-open.svg?raw";

// icon id -> raw SVG markup. Keyed by the exact material-icon-theme id, so the
// ids `icons.ts` returns index straight into this table. Exported so the drift
// guard in iconManifest.test.ts can compare its keys against the generator's
// id source (iconIds.mjs) and the committed manifest.
export const SVGS: Readonly<Record<string, string>> = {
  file,
  typescript,
  react_ts: reactTs,
  javascript,
  react,
  json,
  markdown,
  rust,
  python,
  html,
  css,
  sass,
  less,
  yaml,
  toml,
  xml,
  svg,
  image,
  go,
  java,
  ruby,
  php,
  vue,
  svelte,
  database,
  pdf,
  zip,
  lock,
  console: console_,
  c,
  h,
  cpp,
  hpp,
  csharp,
  kotlin,
  swift,
  dart,
  lua,
  r,
  elixir,
  clojure,
  document,
  tune,
  settings,
  webassembly,
  nodejs,
  tsconfig,
  git,
  docker,
  license,
  readme,
  npm,
  editorconfig,
  vite,
  makefile,
  folder,
  "folder-open": folderOpen,
  "folder-src": folderSrc,
  "folder-src-open": folderSrcOpen,
  "folder-dist": folderDist,
  "folder-dist-open": folderDistOpen,
  "folder-test": folderTest,
  "folder-test-open": folderTestOpen,
  "folder-node": folderNode,
  "folder-node-open": folderNodeOpen,
  "folder-git": folderGit,
  "folder-git-open": folderGitOpen,
  "folder-github": folderGithub,
  "folder-github-open": folderGithubOpen,
  "folder-vscode": folderVscode,
  "folder-vscode-open": folderVscodeOpen,
  "folder-public": folderPublic,
  "folder-public-open": folderPublicOpen,
  "folder-images": folderImages,
  "folder-images-open": folderImagesOpen,
  "folder-resource": folderResource,
  "folder-resource-open": folderResourceOpen,
  "folder-components": folderComponents,
  "folder-components-open": folderComponentsOpen,
  "folder-config": folderConfig,
  "folder-config-open": folderConfigOpen,
  "folder-docs": folderDocs,
  "folder-docs-open": folderDocsOpen,
  "folder-target": folderTarget,
  "folder-target-open": folderTargetOpen,
  "folder-css": folderCss,
  "folder-css-open": folderCssOpen,
  "folder-scripts": folderScripts,
  "folder-scripts-open": folderScriptsOpen,
  "folder-lib": folderLib,
  "folder-lib-open": folderLibOpen,
  "folder-ui": folderUi,
  "folder-ui-open": folderUiOpen,
};

// The SVG markup for an icon id, falling back to the default file or (open)
// folder glyph when the id is outside the bundled subset. `kind` tells the
// fallback which family to use; the tree passes what the entry is.
export function iconSvg(
  iconId: string,
  kind: "file" | "folder" | "folder-open",
): string {
  const hit = SVGS[iconId];
  if (hit) {
    return hit;
  }
  if (kind === "folder") {
    return SVGS[DEFAULT_FOLDER_ICON] ?? SVGS[DEFAULT_FILE_ICON] ?? "";
  }
  if (kind === "folder-open") {
    return SVGS[DEFAULT_FOLDER_OPEN_ICON] ?? SVGS[DEFAULT_FILE_ICON] ?? "";
  }
  return SVGS[DEFAULT_FILE_ICON] ?? "";
}
