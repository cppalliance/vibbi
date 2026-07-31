// The Explorer tree's expanded-directory state, lifted into a lightweight
// service so a command (Collapse Folders) can act on it without importing the
// heavy Explorer component (which pulls DOM-only deps and breaks node tests).
// The Explorer component reads and drives this signal; the cached children stay
// in the component since only it consumes them.
import { createSignal } from "solid-js";

// The set of directory paths currently expanded in the tree.
const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set());
export { expanded, setExpanded };

// Collapses every expanded directory (VS Code's "Collapse Folders in Explorer").
export function collapseExplorer(): void {
  setExpanded(new Set<string>());
}
