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

import { openContextMenu, type ContextMenuItem } from "../services/contextMenu";
import { openDiffPanel } from "../services/diff";
import { openFile } from "../services/editor";
import { onFsChange, roots } from "../services/fs";
import {
  gitCommit,
  gitCommitStaged,
  gitDiscard,
  gitStage,
  gitStatus,
  gitUnstage,
  type GitStatusEntry,
} from "../services/git";
import { notifyError, notifyInfo } from "../services/notifications";
import { basename } from "../services/path";
import { showConfirm } from "../services/quickOpen";
import { displayPath } from "../services/quickOpenFiles";
import { statusBadge } from "./status";

// The workspace's current changed files, newest snapshot from the backend.
const [changes, setChanges] = createSignal<readonly GitStatusEntry[]>([]);

// Reloads the changed-files list from the backend.
async function refresh(): Promise<void> {
  setChanges(await gitStatus());
}

// Stages `entry`'s file (adds it to the index), then refreshes. A failure is
// surfaced as the backend message.
async function stageEntry(entry: GitStatusEntry): Promise<void> {
  try {
    await gitStage(entry.path);
    await refresh();
  } catch (err) {
    notifyError(typeof err === "string" ? err : "Stage failed");
  }
}

// Unstages `entry`'s file (resets its index entry to HEAD), then refreshes.
async function unstageEntry(entry: GitStatusEntry): Promise<void> {
  try {
    await gitUnstage(entry.path);
    await refresh();
  } catch (err) {
    notifyError(typeof err === "string" ? err : "Unstage failed");
  }
}

// Confirms, then discards `entry`'s changes: an untracked file is trashed, a
// tracked file reverts to HEAD. Refreshes the list on success; a failure is
// surfaced as its backend message.
async function discardEntry(entry: GitStatusEntry): Promise<void> {
  const name = basename(entry.path);
  const untracked = entry.status === "untracked";
  const confirmed = await showConfirm({
    message: untracked
      ? `Delete '${name}'?`
      : `Discard changes to '${name}'?`,
    detail: untracked
      ? "The file will be moved to the OS trash."
      : "Your uncommitted changes to this file will be lost.",
    confirmLabel: untracked ? "Delete" : "Discard Changes",
    danger: true,
  });
  if (!confirmed) {
    return;
  }
  try {
    await gitDiscard(entry.path);
    notifyInfo(untracked ? "Deleted" : "Discarded changes");
    await refresh();
  } catch (err) {
    notifyError(typeof err === "string" ? err : "Discard failed");
  }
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
  // Clicking a row opens the most useful view for its status: a deleted file
  // (no working copy) is inert; an untracked file has no HEAD to diff, so it
  // opens directly; anything else opens the side-by-side diff against HEAD.
  const open = (): void => {
    const { status, path } = props.entry;
    if (status === "deleted") {
      return;
    }
    if (status === "untracked") {
      void openFile(path);
      return;
    }
    openDiffPanel(path);
  };
  // Right-click: open, stage/unstage (by which group the row is in), and a
  // discard/delete action (a deleted working-tree file offers no open).
  const onContextMenu = (event: MouseEvent): void => {
    const { status, staged } = props.entry;
    const items: ContextMenuItem[] = [];
    if (!(status === "deleted" && !staged)) {
      items.push({
        id: "scm.open",
        label: status === "untracked" ? "Open File" : "Open Changes",
        run: open,
      });
    }
    items.push(
      staged
        ? { id: "scm.unstage", label: "Unstage Changes", run: () => void unstageEntry(props.entry) }
        : { id: "scm.stage", label: "Stage Changes", run: () => void stageEntry(props.entry) },
    );
    if (!staged) {
      items.push(
        { id: "scm.sep", separator: true },
        {
          id: "scm.discard",
          label: status === "untracked" ? "Delete (Move to Trash)" : "Discard Changes",
          run: () => void discardEntry(props.entry),
        },
      );
    }
    openContextMenu(event, items);
  };
  return (
    <div class="vibbi-scm-row" title={props.entry.path} onContextMenu={onContextMenu}>
      <button type="button" class="vibbi-scm-open" onClick={open}>
        <span class="vibbi-scm-name">{basename(props.entry.path)}</span>
        <span class="vibbi-scm-dir">{relativeDir(props.entry.path)}</span>
      </button>
      <button
        type="button"
        class="vibbi-scm-action"
        title={props.entry.staged ? "Unstage Changes" : "Stage Changes"}
        aria-label={props.entry.staged ? "Unstage Changes" : "Stage Changes"}
        onClick={() =>
          void (props.entry.staged ? unstageEntry(props.entry) : stageEntry(props.entry))
        }
      >
        <i
          class={`codicon codicon-${props.entry.staged ? "remove" : "add"}`}
          aria-hidden="true"
        />
      </button>
      <span
        class={`vibbi-scm-badge vibbi-scm-${props.entry.status}`}
        title={badge().title}
        aria-label={badge().title}
      >
        {badge().letter}
      </span>
    </div>
  );
}

export default function SourceControl(): JSX.Element {
  const [message, setMessage] = createSignal("");
  const [committing, setCommitting] = createSignal(false);

  const staged = (): GitStatusEntry[] => changes().filter((entry) => entry.staged);
  const unstaged = (): GitStatusEntry[] => changes().filter((entry) => !entry.staged);

  // Stages or unstages every file in a group, then refreshes once. Iterates the
  // per-file commands (typical change sets are small); a single failure is
  // surfaced and stops the batch.
  const stageAll = async (): Promise<void> => {
    try {
      for (const entry of unstaged()) {
        await gitStage(entry.path);
      }
      await refresh();
    } catch (err) {
      notifyError(typeof err === "string" ? err : "Stage failed");
    }
  };
  const unstageAll = async (): Promise<void> => {
    try {
      for (const entry of staged()) {
        await gitUnstage(entry.path);
      }
      await refresh();
    } catch (err) {
      notifyError(typeof err === "string" ? err : "Unstage failed");
    }
  };
  // Commit the staged changes when any are staged; otherwise stage-all and
  // commit (VS Code's default), so the one button always does the useful thing.
  const commitLabel = (): string => (staged().length > 0 ? "Commit" : "Commit All");

  // Commits with the typed message: the index when there are staged changes,
  // else everything. On success the message clears and the list refreshes; a
  // failure (blank message, unset identity, nothing to commit) is surfaced.
  const commit = async (): Promise<void> => {
    const text = message().trim();
    if (text === "" || committing()) {
      return;
    }
    setCommitting(true);
    try {
      if (staged().length > 0) {
        await gitCommitStaged(text);
      } else {
        await gitCommit(text);
      }
      setMessage("");
      notifyInfo("Committed changes");
      await refresh();
    } catch (err) {
      notifyError(typeof err === "string" ? err : "Commit failed");
    } finally {
      setCommitting(false);
    }
  };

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
      <div class="vibbi-scm-commit">
        <textarea
          class="vibbi-scm-message"
          rows={2}
          placeholder="Message (Ctrl+Enter to commit all)"
          value={message()}
          onInput={(event) => setMessage(event.currentTarget.value)}
          onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
              event.preventDefault();
              void commit();
            }
          }}
        />
        <button
          type="button"
          class="vibbi-scm-commit-btn"
          disabled={message().trim() === "" || committing()}
          onClick={() => void commit()}
        >
          {commitLabel()}
        </button>
      </div>
      <Show
        when={changes().length > 0}
        fallback={<div class="vibbi-scm-empty">No changes.</div>}
      >
        <Show when={staged().length > 0}>
          <div class="vibbi-scm-group-header">
            <span>Staged Changes</span>
            <button
              type="button"
              class="vibbi-scm-group-action"
              title="Unstage All Changes"
              aria-label="Unstage All Changes"
              onClick={() => void unstageAll()}
            >
              <i class="codicon codicon-remove" aria-hidden="true" />
            </button>
          </div>
          <For each={staged()}>{(entry) => <ChangeRow entry={entry} />}</For>
        </Show>
        <Show when={unstaged().length > 0}>
          <div class="vibbi-scm-group-header">
            <span>Changes</span>
            <button
              type="button"
              class="vibbi-scm-group-action"
              title="Stage All Changes"
              aria-label="Stage All Changes"
              onClick={() => void stageAll()}
            >
              <i class="codicon codicon-add" aria-hidden="true" />
            </button>
          </div>
          <For each={unstaged()}>{(entry) => <ChangeRow entry={entry} />}</For>
        </Show>
      </Show>
    </div>
  );
}
