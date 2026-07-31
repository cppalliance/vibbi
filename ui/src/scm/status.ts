// Pure presentation for a git file status: the single-letter badge and its
// tooltip shown in the Source Control view, mirroring VS Code's M/A/D/R/U
// letters. Kept free of Solid/DOM so the mapping is unit-testable and the
// component stays a thin renderer.
import type { GitFileStatus } from "../services/git";

// The badge letter and accessible label for a file status.
export interface StatusBadge {
  readonly letter: string;
  readonly title: string;
}

// Total mapping from status to its badge, so adding a status without a badge is
// a compile error (one source of truth, no drift with the Rust enum).
const BADGES: Record<GitFileStatus, StatusBadge> = {
  modified: { letter: "M", title: "Modified" },
  added: { letter: "A", title: "Added" },
  deleted: { letter: "D", title: "Deleted" },
  renamed: { letter: "R", title: "Renamed" },
  untracked: { letter: "U", title: "Untracked" },
  conflicted: { letter: "!", title: "Conflicted" },
};

// The badge (letter + tooltip) for a git file status.
export function statusBadge(status: GitFileStatus): StatusBadge {
  return BADGES[status];
}
