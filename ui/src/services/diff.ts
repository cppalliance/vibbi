// Opens a Source Control diff panel: a side-by-side view of a file's HEAD vs
// working-tree contents (see diff/panel.ts). The panel id is derived from the
// path so opening the same file's diff twice reveals the existing tab rather
// than stacking duplicates. Placed in the center editor area (never a reserved
// group), like editors and the browser.
import { getDockApi } from "./dock";
import { editorGroupTarget } from "./editorGroup";
import { basename } from "./path";

// The stable panel id for a file's diff. The `diff:` prefix keeps it distinct
// from editor panels (`editor:`), so it is never treated as an editor tab.
function diffPanelId(path: string): string {
  return `diff:${path}`;
}

// Opens (or reveals) the diff panel for the file at `path`. No-op when the dock
// is not mounted.
export function openDiffPanel(path: string): void {
  const api = getDockApi();
  if (!api) {
    return;
  }
  const id = diffPanelId(path);
  const existing = api.getPanel(id);
  if (existing) {
    existing.api.setActive();
    return;
  }
  api.addPanel({
    id,
    component: "diff",
    title: `${basename(path)} (Diff)`,
    params: { path },
    position: editorGroupTarget(api),
  });
}
