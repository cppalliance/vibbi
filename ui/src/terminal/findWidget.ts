// A small find widget for the terminal panel, matching Cursor/VS Code's
// terminal search: an input, a match-count readout, previous/next buttons and a
// close button, overlaid at the top-right of the terminal. It owns only its DOM
// and keyboard behaviour; the actual search runs in the panel through the xterm
// search addon, which the widget drives via the injected handlers. Keeping the
// addon out of here lets the panel own addon lifecycle and keeps this module a
// single concern (the widget), styled entirely through design tokens in
// shell.css.

// The search actions the widget delegates to the panel. `onSearch` runs an
// incremental find as the query changes; `onNext`/`onPrevious` step matches;
// `onClose` hides the widget and returns focus to the terminal.
export interface TerminalFindHandlers {
  readonly onSearch: (query: string) => void;
  readonly onNext: (query: string) => void;
  readonly onPrevious: (query: string) => void;
  readonly onClose: () => void;
}

// The match tally reported by the search addon: `resultIndex` is the 0-based
// active match (or -1 when the highlight threshold is exceeded) and
// `resultCount` the total.
export interface TerminalFindResults {
  readonly resultIndex: number;
  readonly resultCount: number;
}

// Builds a codicon button with an accessible label.
function makeButton(icon: string, label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "vibbi-terminal-find-btn";
  button.title = label;
  button.setAttribute("aria-label", label);
  const glyph = document.createElement("span");
  glyph.className = `codicon codicon-${icon}`;
  button.appendChild(glyph);
  return button;
}

export class TerminalFindWidget {
  private readonly container: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private readonly countLabel: HTMLSpanElement;
  private readonly handlers: TerminalFindHandlers;
  private open = false;

  constructor(handlers: TerminalFindHandlers) {
    this.handlers = handlers;

    this.container = document.createElement("div");
    this.container.className = "vibbi-terminal-find";

    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.className = "vibbi-terminal-find-input";
    this.input.placeholder = "Find";
    this.input.setAttribute("aria-label", "Find in terminal");

    this.countLabel = document.createElement("span");
    this.countLabel.className = "vibbi-terminal-find-count";

    const previous = makeButton("arrow-up", "Previous match (Shift+Enter)");
    const next = makeButton("arrow-down", "Next match (Enter)");
    const close = makeButton("close", "Close (Escape)");

    this.container.append(this.input, this.countLabel, previous, next, close);

    this.input.addEventListener("input", () => {
      this.handlers.onSearch(this.input.value);
    });
    this.input.addEventListener("keydown", (event) => this.onInputKeydown(event));
    previous.addEventListener("click", () => this.handlers.onPrevious(this.input.value));
    next.addEventListener("click", () => this.handlers.onNext(this.input.value));
    close.addEventListener("click", () => this.handlers.onClose());
  }

  get element(): HTMLElement {
    return this.container;
  }

  isOpen(): boolean {
    return this.open;
  }

  // Reveals the widget, focusing and selecting the input so the user can type or
  // replace the previous query. Re-runs the search when a query is already
  // present so opening over an existing term restores its highlights.
  show(): void {
    this.open = true;
    this.container.classList.add("is-visible");
    this.input.focus();
    this.input.select();
    if (this.input.value.length > 0) {
      this.handlers.onSearch(this.input.value);
    }
  }

  hide(): void {
    this.open = false;
    this.container.classList.remove("is-visible");
  }

  // Updates the "n of m" readout. Blank when there is no query; "No results"
  // when a query matches nothing; a plain count when the active index is beyond
  // the addon's highlight threshold (reported as -1).
  setResults(results: TerminalFindResults | undefined): void {
    if (this.input.value.length === 0) {
      this.countLabel.textContent = "";
      return;
    }
    const count = results?.resultCount ?? 0;
    if (count === 0) {
      this.countLabel.textContent = "No results";
      return;
    }
    const index = results?.resultIndex ?? -1;
    this.countLabel.textContent =
      index < 0 ? `${count} results` : `${index + 1} of ${count}`;
  }

  dispose(): void {
    this.container.remove();
  }

  private onInputKeydown(event: KeyboardEvent): void {
    if (event.key === "Enter") {
      event.preventDefault();
      const query = this.input.value;
      if (event.shiftKey) {
        this.handlers.onPrevious(query);
      } else {
        this.handlers.onNext(query);
      }
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      this.handlers.onClose();
    }
  }
}
