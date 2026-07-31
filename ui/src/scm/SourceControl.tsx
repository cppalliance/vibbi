// The Source Control view: the workspace's changed files (working tree vs git
// HEAD) in the primary side bar, mirroring VS Code's SCM changes list. Each row
// shows the file name, its workspace-relative directory (dimmed), and a status
// badge (M/A/D/R/U/!); clicking a row opens the file in an editor - where the
// git gutter then shows the line-level changes. The list refreshes on mount and
// (debounced) whenever the backend reports a filesystem change, so it tracks
// edits, saves, and branch operations without a manual refresh.
//
// Like the Explorer, the small reactive surface lives in module-local signals
// here rather than a store; this view is their only reader.
import { For, Show, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import type { UnlistenFn } from "@tauri-apps/api/event";

import { openFile } from "../services/editor";
import { onFsChange, roots } from "../services/fs";
import { gitStatus, type GitStatusEntry } from "../services/git";
import { basename } from "../services/path";
import { displayPath } from "../services/quickOpenFiles";
import { statusBadge } from "./status";

// The workspace's current changed files, newest snapshot from the backend.
const [changes, setChanges] = createSignal<readonly GitStatusEntry[]>([]);

// Reloads the changed-files list from the backend.
async function refresh(): Promise<void> {
  setChanges(await gitStatus());
}

// The workspace-relative directory of a changed file (dimmed beside the name):
// the display path minus its final component, or an empty string when the file
// sits directly at a root (display path has no separator).
function relativeDir(path: string): string {
  const display = displayPath(path, roots());
  const cut = display.lastIndexOf("/");
  return cut >= 0 ? display.slice(0, cut) : "";
}

function ChangeRow(props: { entry: GitStatusEntry }): JSX.Element {
  const badge = (): ReturnType<typeof statusBadge> => statusBadge(props.entry.status);
  // A deleted file has nothing to open (there is no diff editor yet), so its row
  // is inert rather than opening an editor onto a missing path (which errors).
  const open = (): void => {
    if (props.entry.status !== "deleted") {
      void openFile(props.entry.path);
    }
  };
  return (
    <button
      type="button"
      class="vibbi-scm-row"
      title={props.entry.path}
      onClick={open}
    >
      <span class="vibbi-scm-name">{basename(props.entry.path)}</span>
      <span class="vibbi-scm-dir">{relativeDir(props.entry.path)}</span>
      <span
        class={`vibbi-scm-badge vibbi-scm-${props.entry.status}`}
        title={badge().title}
        aria-label={badge().title}
      >
        {badge().letter}
      </span>
    </button>
  );
}

export default function SourceControl(): JSX.Element {
  onMount(() => {
    void refresh();

    // Coalesce a burst of watcher events into one refresh, matching the
    // Explorer's debounce, so saves and edits update the list promptly.
    let timer: number | undefined;
    let disposed = false;
    let unlisten: UnlistenFn | undefined;
    void onFsChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void refresh(), 300);
    }).then((fn) => {
      if (disposed) {
        fn();
      } else {
        unlisten = fn;
      }
    });

    onCleanup(() => {
      disposed = true;
      window.clearTimeout(timer);
      unlisten?.();
    });
  });

  return (
    <div class="vibbi-scm">
      <Show
        when={changes().length > 0}
        fallback={<div class="vibbi-scm-empty">No changes.</div>}
      >
        <For each={changes()}>{(entry) => <ChangeRow entry={entry} />}</For>
      </Show>
    </div>
  );
}
