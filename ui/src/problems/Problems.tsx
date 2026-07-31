// The Problems panel: lists the diagnostics the language servers have published,
// grouped by file, with a severity glyph and location. Clicking a row opens the
// file and scrolls to the diagnostic. Reads the reactive diagnostics store; the
// editor's inline squiggles are drawn independently by the LSP client, so this
// is purely the aggregated list.
import { For, Show, type JSX } from "solid-js";

import {
  DIAGNOSTIC_SEVERITY,
  problemsByFile,
  type ProblemItem,
} from "../editor/lsp/diagnostics";
import { fileUriToPath } from "../editor/lsp/uri";
import { openFile } from "../services/editor";
import { basename } from "../services/path";

// The Codicon glyph for a diagnostic severity.
function severityIcon(severity: number): string {
  switch (severity) {
    case DIAGNOSTIC_SEVERITY.error:
      return "error";
    case DIAGNOSTIC_SEVERITY.warning:
      return "warning";
    case DIAGNOSTIC_SEVERITY.hint:
      return "lightbulb";
    default:
      return "info";
  }
}

// The CSS modifier class for a severity's colour.
function severityClass(severity: number): string {
  switch (severity) {
    case DIAGNOSTIC_SEVERITY.error:
      return "vibbi-problem-error";
    case DIAGNOSTIC_SEVERITY.warning:
      return "vibbi-problem-warning";
    default:
      return "vibbi-problem-info";
  }
}

export default function Problems(): JSX.Element {
  const files = (): [string, readonly ProblemItem[]][] => [
    ...problemsByFile().entries(),
  ];
  const total = (): number =>
    files().reduce((sum, [, items]) => sum + items.length, 0);

  const openAt = (uri: string, item: ProblemItem): void => {
    // Diagnostics are 0-based; openFile takes 1-based line/column.
    void openFile(fileUriToPath(uri), item.line + 1, item.character + 1);
  };

  return (
    <div class="vibbi-problems">
      <Show
        when={total() > 0}
        fallback={<div class="vibbi-problems-empty">No problems have been detected.</div>}
      >
        <For each={files()}>
          {([uri, items]) => (
            <div class="vibbi-problems-file">
              <div class="vibbi-problems-filename">
                <i class="codicon codicon-file" aria-hidden="true" />
                {basename(fileUriToPath(uri))}
              </div>
              <For each={items}>
                {(item) => (
                  <button
                    type="button"
                    class="vibbi-problems-row"
                    onClick={() => openAt(uri, item)}
                  >
                    <i
                      class={`codicon codicon-${severityIcon(item.severity)} ${severityClass(item.severity)}`}
                      aria-hidden="true"
                    />
                    <span class="vibbi-problems-msg">{item.message}</span>
                    <Show when={item.source !== ""}>
                      <span class="vibbi-problems-src">{item.source}</span>
                    </Show>
                    <span class="vibbi-problems-pos">
                      {item.line + 1}:{item.character + 1}
                    </span>
                  </button>
                )}
              </For>
            </div>
          )}
        </For>
      </Show>
    </div>
  );
}
