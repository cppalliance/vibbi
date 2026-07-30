// Git service: the frontend boundary to the backend's git-diff command that
// powers the editor gutter change bars. A file outside a repository (or any
// diff failure) yields no changes, so the gutter simply stays empty rather than
// surfacing an error - git is an enhancement, never required.
import { commands, type GitLineChange } from "../bindings";

export type { GitChangeKind, GitLineChange } from "../bindings";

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
