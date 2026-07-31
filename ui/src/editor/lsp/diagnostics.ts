// The diagnostics store: captures the `textDocument/publishDiagnostics` a
// language server pushes and exposes them as a reactive, per-file map for the
// Problems panel. The editor's inline squiggles are drawn separately by the LSP
// client's own diagnostics extension; this store only aggregates, so a file's
// problems can be listed and jumped to.
//
// The notification payload crosses a process boundary, so it is read defensively
// from `unknown` by a pure, tested normalizer; the store itself is a single Solid
// signal (the lean module-scoped pattern used elsewhere in the app).
import { createSignal } from "solid-js";

// LSP DiagnosticSeverity: 1 Error, 2 Warning, 3 Information, 4 Hint.
export const DIAGNOSTIC_SEVERITY = {
  error: 1,
  warning: 2,
  information: 3,
  hint: 4,
} as const;

// One normalized diagnostic for the Problems panel: where it is (0-based, as LSP
// reports) and what it says.
export interface ProblemItem {
  readonly severity: number;
  readonly message: string;
  readonly source: string;
  readonly line: number;
  readonly character: number;
}

// The result of reading a publishDiagnostics notification: which file, and its
// current full set of problems (an empty list clears the file).
export interface FileDiagnostics {
  readonly uri: string;
  readonly items: readonly ProblemItem[];
}

// Reads a `{ line, character }` position from an unknown value, or null.
function readPosition(value: unknown): { line: number; character: number } | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const { line } = record;
  const character = record["character"];
  if (typeof line !== "number" || typeof character !== "number") {
    return null;
  }
  return { line, character };
}

// Normalizes one raw diagnostic into a `ProblemItem`, or null when it lacks a
// message or a range.
function normalizeItem(value: unknown): ProblemItem | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const { message } = record;
  if (typeof message !== "string") {
    return null;
  }
  const range = record["range"];
  const start =
    typeof range === "object" && range !== null
      ? readPosition((range as Record<string, unknown>)["start"])
      : null;
  if (!start) {
    return null;
  }
  return {
    severity:
      typeof record["severity"] === "number"
        ? record["severity"]
        : DIAGNOSTIC_SEVERITY.error,
    message,
    source: typeof record["source"] === "string" ? record["source"] : "",
    line: start.line,
    character: start.character,
  };
}

// Normalizes a `textDocument/publishDiagnostics` payload into a file's problems,
// or null when the payload has no usable file URI.
export function normalizePublishDiagnostics(params: unknown): FileDiagnostics | null {
  if (typeof params !== "object" || params === null) {
    return null;
  }
  const record = params as Record<string, unknown>;
  const { uri } = record;
  if (typeof uri !== "string") {
    return null;
  }
  const raw = record["diagnostics"];
  const items: ProblemItem[] = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const item = normalizeItem(entry);
      if (item) {
        items.push(item);
      }
    }
  }
  return { uri, items };
}

// The per-file problems map, keyed by file URI. A single signal holding an
// immutable Map, replaced on each update so Solid tracks the change.
const [problemsByFile, setProblemsByFile] = createSignal<
  ReadonlyMap<string, readonly ProblemItem[]>
>(new Map());
export { problemsByFile };

// Totals errors and warnings across all files, for the status bar summary.
export function diagnosticCounts(
  problems: ReadonlyMap<string, readonly ProblemItem[]>,
): { errors: number; warnings: number } {
  let errors = 0;
  let warnings = 0;
  for (const items of problems.values()) {
    for (const item of items) {
      if (item.severity === DIAGNOSTIC_SEVERITY.error) {
        errors += 1;
      } else if (item.severity === DIAGNOSTIC_SEVERITY.warning) {
        warnings += 1;
      }
    }
  }
  return { errors, warnings };
}

// Records a file's current problems, replacing any prior set for that file. An
// empty set removes the file from the map (its problems were resolved).
export function setFileDiagnostics(diagnostics: FileDiagnostics): void {
  const next = new Map(problemsByFile());
  if (diagnostics.items.length === 0) {
    next.delete(diagnostics.uri);
  } else {
    next.set(diagnostics.uri, diagnostics.items);
  }
  setProblemsByFile(next);
}
