// Git service: the frontend boundary to the backend's git-diff command that
// powers the editor gutter change bars. A file outside a repository (or any
// diff failure) yields no changes, so the gutter simply stays empty rather than
// surfacing an error - git is an enhancement, never required.
import { commands, type GitLineChange, type GitStatusEntry } from "../bindings";

export type {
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
