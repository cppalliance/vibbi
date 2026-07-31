// The Outline side-bar view: the symbol tree of the active editor's document,
// sourced from its language server (textDocument/documentSymbol) and normalized
// by the LSP outline helper. Clicking a symbol scrolls the editor to it. The
// tree follows the focused editor via the `activeEditorDoc` signal; it is
// re-queried when the active document changes (a document edited in place
// refreshes on the next activation - live-on-edit is a later refinement).
import { createEffect, createSignal, For, Show, type JSX } from "solid-js";

import { lspLanguageFor } from "../editor/lsp/languages";
import { type OutlineSymbol, symbolKindIcon } from "../editor/lsp/outline";
import { documentSymbols } from "../editor/lsp/client";
import { activeEditorDoc, revealEditorPosition } from "../services/editor";

// What the view is currently showing, so the empty state can explain itself.
type OutlineStatus = "none" | "unsupported" | "loading" | "empty" | "ready";

export default function Outline(): JSX.Element {
  const [symbols, setSymbols] = createSignal<readonly OutlineSymbol[]>([]);
  const [status, setStatus] = createSignal<OutlineStatus>("none");
  // Guards against a slow response for a document the user already switched away
  // from painting over the newer one.
  let queryToken = 0;

  createEffect(() => {
    const doc = activeEditorDoc();
    const current = ++queryToken;
    if (!doc) {
      setSymbols([]);
      setStatus("none");
      return;
    }
    // Only file-backed documents in a language with a server can have symbols.
    if (!doc.path || lspLanguageFor(doc.languageId) === null) {
      setSymbols([]);
      setStatus("unsupported");
      return;
    }
    setStatus("loading");
    void documentSymbols(doc).then((next) => {
      if (current !== queryToken) {
        return;
      }
      setSymbols(next);
      setStatus(next.length === 0 ? "empty" : "ready");
    });
  });

  const jumpTo = (symbol: OutlineSymbol): void => {
    const doc = activeEditorDoc();
    if (doc) {
      // Outline positions are 0-based; the reveal API is 1-based.
      revealEditorPosition(doc.id, symbol.selectionLine + 1, symbol.selectionCharacter + 1);
    }
  };

  const emptyMessage = (): string => {
    switch (status()) {
      case "none":
        return "No editor is active.";
      case "unsupported":
        return "No symbols for this file type.";
      case "loading":
        return "Loading symbols...";
      case "empty":
        return "No symbols found.";
      case "ready":
        return "";
    }
  };

  return (
    <div class="vibbi-outline">
      <Show
        when={status() === "ready"}
        fallback={<div class="vibbi-outline-empty">{emptyMessage()}</div>}
      >
        <OutlineNodes nodes={symbols()} depth={0} onSelect={jumpTo} />
      </Show>
    </div>
  );
}

// Renders a list of sibling symbols at a given nesting `depth`, recursing into
// each symbol's children. Split out so the recursion is a plain component.
function OutlineNodes(props: {
  readonly nodes: readonly OutlineSymbol[];
  readonly depth: number;
  readonly onSelect: (symbol: OutlineSymbol) => void;
}): JSX.Element {
  return (
    <For each={props.nodes}>
      {(node) => (
        <>
          <button
            type="button"
            class="vibbi-outline-row"
            style={{ "padding-left": `${8 + props.depth * 14}px` }}
            title={node.detail ? `${node.name} ${node.detail}` : node.name}
            onClick={() => props.onSelect(node)}
          >
            <i
              class={`codicon codicon-${symbolKindIcon(node.kind)}`}
              aria-hidden="true"
            />
            <span class="vibbi-outline-name">{node.name}</span>
            <Show when={node.detail !== ""}>
              <span class="vibbi-outline-detail">{node.detail}</span>
            </Show>
          </button>
          <Show when={node.children.length > 0}>
            <OutlineNodes
              nodes={node.children}
              depth={props.depth + 1}
              onSelect={props.onSelect}
            />
          </Show>
        </>
      )}
    </For>
  );
}
