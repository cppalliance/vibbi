// A reusable Dockview content renderer that hosts a Solid component. Dockview is
// framework-agnostic and drives panel DOM imperatively; this primitive bridges
// that gap by mounting a Solid component with `render()` on init and tearing its
// reactive root down on dispose, so a docked Solid view (Explorer, Search, chat)
// leaks no reactive scope, effect, or watcher when its tab closes.
import type {
  GroupPanelPartInitParameters,
  IContentRenderer,
} from "dockview-core";
import type { JSX } from "solid-js";
import { render } from "solid-js/web";

// The view a `SolidPanel` mounts: a zero-prop Solid component. `JSX.Element`
// already includes a component reference (a bare `() => JSX.Element` is a valid
// element that Solid resolves), so this single signature also accepts a thunk
// that returns a component or a view.
export type SolidPanelComponent = () => JSX.Element;

export class SolidPanel implements IContentRenderer {
  private readonly root: HTMLElement;
  private readonly component: SolidPanelComponent;
  // The disposer `render()` hands back; null until mounted and after teardown so
  // dispose is idempotent and safe before init has run.
  private disposeRoot: (() => void) | null = null;

  constructor(component: SolidPanelComponent) {
    this.component = component;
    this.root = document.createElement("div");
    this.root.className = "vibbi-solid-panel";
  }

  get element(): HTMLElement {
    return this.root;
  }

  init(_params: GroupPanelPartInitParameters): void {
    // `render()` returns a disposer that both disposes the reactive root and
    // empties the host element (`element.textContent = ""`).
    this.disposeRoot = render(this.component, this.root);
  }

  dispose(): void {
    if (!this.disposeRoot) {
      return;
    }
    const disposeRoot = this.disposeRoot;
    this.disposeRoot = null;
    disposeRoot();
  }
}
