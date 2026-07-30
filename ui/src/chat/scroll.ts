// Pure, DOM-free scroll decisions for the chat transcript's stick-to-bottom
// behavior. The panel measures its scroll container (scrollTop/scrollHeight/
// clientHeight) and a user-detach flag, then asks these functions what to do,
// so the follow logic is unit tested without a DOM.

// True when the scroll position is at, or within `threshold` px of, the bottom.
// `threshold` absorbs sub-pixel rounding and a line's leading so a near-bottom
// viewport still counts as at the bottom for the follow decision.
export function isAtBottom(
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
  threshold: number,
): boolean {
  return scrollHeight - clientHeight - scrollTop <= threshold;
}

// True when newly appended content should pull the viewport to the bottom: only
// while the viewport is at the bottom AND the user has not detached by scrolling
// up. Detach wins, so a stream never yanks a user who has scrolled back to read.
export function shouldFollow(atBottom: boolean, userDetached: boolean): boolean {
  return atBottom && !userDetached;
}
