// Git service: the frontend boundary to the backend's git-diff command that
// powers the editor gutter change bars. A file outside a repository (or any
// diff failure) yields no changes, so the gutter simply stays empty rather than
// surfacing an error - git is an enhancement, never required.
import {
  commands,
  type GitBlameHunk,
  type GitLineChange,
  type GitStatusEntry,
} from "../bindings";

export type {
  GitBlameHunk,
  GitChangeKind,
  GitFileStatus,
  GitLineChange,
  GitStatusEntry,
} from "../bindings";

// Diffs `content` (the file's live editor text) against its git HEAD version,
// returning the changed line runs. Returns an empty list outside Tauri, outside
// a repository, or on any failure.
export async function gitDiff(
  path: string,
  content: string,
): Promise<GitLineChange[]> {
  try {
    return await commands.gitDiff(path, content);
  } catch (err) {
    console.warn("git_diff failed", path, err);
    return [];
  }
}

// The committed (HEAD) contents of the file at `path`, or null when it is
// untracked, outside a repository, outside Tauri, or on failure - the diff view
// then treats the "before" side as empty (a new-file diff).
export async function gitHeadFile(path: string): Promise<string | null> {
  try {
    return await commands.gitHeadFile(path);
  } catch (err) {
    console.warn("git_head_file failed", path, err);
    return null;
  }
}

// Stages all changes and commits them with `message` (commit-all). Rejects with
// the backend's message (blank message, unset git identity, nothing to commit),
// which the caller surfaces as a notification - errors are NOT swallowed here,
// since the user needs to know a commit did not happen.
export async function gitCommit(message: string): Promise<void> {
  await commands.gitCommit(message);
}

// Discards the working-tree changes to `path` (revert tracked, trash untracked).
// Destructive; the caller confirms first. Rejects with the backend message,
// which the caller surfaces - errors are NOT swallowed.
export async function gitDiscard(path: string): Promise<void> {
  await commands.gitDiscard(path);
}

// Stages the file at `path` (adds it to the index). Rejects with the backend
// message on failure, which the caller surfaces.
export async function gitStage(path: string): Promise<void> {
  await commands.gitStage(path);
}

// Unstages the file at `path` (resets its index entry to HEAD). Rejects with the
// backend message on failure.
export async function gitUnstage(path: string): Promise<void> {
  await commands.gitUnstage(path);
}

// Commits the currently staged changes (the index) with `message`, without
// staging anything first. Rejects with the backend message (blank message,
// unset identity, nothing staged), which the caller surfaces.
export async function gitCommitStaged(message: string): Promise<void> {
  await commands.gitCommitStaged(message);
}

// Blames the file at `path` for the editor's current-line annotation. Returns
// an empty list outside Tauri, outside a repository, for an untracked file, or
// on failure, so the annotation is simply absent.
export async function gitBlame(path: string): Promise<GitBlameHunk[]> {
  try {
    return await commands.gitBlame(path);
  } catch (err) {
    console.warn("git_blame failed", path, err);
    return [];
  }
}

// Lists the workspace's changed files for the Source Control view. Returns an
// empty list outside Tauri, outside a repository, or on any failure, so the
// view degrades to "no changes" rather than an error.
export async function gitStatus(): Promise<GitStatusEntry[]> {
  try {
    return await commands.gitStatus();
  } catch (err) {
    console.warn("git_status failed", err);
    return [];
  }
}
