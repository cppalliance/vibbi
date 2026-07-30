// Stick-to-bottom scroll behaviour for the chat transcript. Extracted from the
// panel so the panel is left with rendering/streaming and this owns the single
// concern of "keep the latest turn in view unless the user scrolled up". The
// pure follow/at-bottom decisions live in `scroll.ts`; this is the DOM
// orchestration around them (listeners, the coalescing rAF, the jump button).
import { isAtBottom, shouldFollow } from "./scroll";

// How close to the bottom (px) still counts as "at bottom" for the follow
// decision, absorbing sub-pixel rounding and a line's leading.
const FOLLOW_THRESHOLD_PX = 32;

// Owns the transcript's stick-to-bottom behaviour: a user scroll detaches or
// reattaches follow, the jump button reattaches on click, and content growth
// (observed on the content element) coalesces into a single pending rAF.
export class FollowController {
  private readonly transcript: HTMLElement;
  private readonly jumpButton: HTMLButtonElement;
  private readonly resizeObserver: ResizeObserver;

  private rafId = 0;
  private disposed = false;
  // `userDetached` flips true once the user scrolls up, pausing auto-follow
  // until they return to the bottom (or hit the jump button).
  private userDetached = false;

  constructor(
    transcript: HTMLElement,
    content: HTMLElement,
    jumpButton: HTMLButtonElement,
  ) {
    this.transcript = transcript;
    this.jumpButton = jumpButton;
    this.transcript.addEventListener("scroll", this.onScroll, { passive: true });
    this.jumpButton.addEventListener("click", this.onJump);
    this.resizeObserver = new ResizeObserver(() => this.schedule());
    this.resizeObserver.observe(content);
  }

  // Coalesces follow work (from a state change or content growth) into a single
  // pending rAF: on the frame, reinforce the bottom pin when still following,
  // then refresh the button. overflow-anchor does the jitter-free pinning; this
  // is an idempotent backstop that stays a no-op when already pinned.
  schedule(): void {
    if (this.rafId !== 0 || this.disposed) {
      return;
    }
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0;
      if (this.disposed) {
        return;
      }
      if (shouldFollow(this.atBottom(), this.userDetached)) {
        this.pinToBottom();
      }
      this.updateJumpButton();
    });
  }

  // Tears down the scroll machinery so a queued follow cannot touch detached
  // DOM: stop observing growth, drop the pending rAF, remove the listeners.
  dispose(): void {
    this.disposed = true;
    this.resizeObserver.disconnect();
    if (this.rafId !== 0) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.transcript.removeEventListener("scroll", this.onScroll);
    this.jumpButton.removeEventListener("click", this.onJump);
  }

  // Recomputes attachment on every scroll: reaching the bottom reattaches
  // (resumes follow, hides the button); scrolling up detaches (shows it).
  private readonly onScroll = (): void => {
    this.userDetached = !this.atBottom();
    this.updateJumpButton();
  };

  // The jump button (and returning to the bottom) reattaches and snaps down.
  private readonly onJump = (): void => {
    this.userDetached = false;
    this.pinToBottom();
    this.updateJumpButton();
  };

  private atBottom(): boolean {
    return isAtBottom(
      this.transcript.scrollTop,
      this.transcript.scrollHeight,
      this.transcript.clientHeight,
      FOLLOW_THRESHOLD_PX,
    );
  }

  private pinToBottom(): void {
    this.transcript.scrollTop = this.transcript.scrollHeight;
  }

  // The button is shown only while detached (user scrolled up); attached or
  // at-bottom hides it.
  private updateJumpButton(): void {
    this.jumpButton.hidden = !this.userDetached;
  }
}
