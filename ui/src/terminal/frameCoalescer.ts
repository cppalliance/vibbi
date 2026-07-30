// Coalesces repeated requests into at most one callback per animation frame.
//
// A burst of resize events (drag-resizing a panel, a ResizeObserver storm, a
// layout pass firing many times) would otherwise fit the terminal repeatedly
// within a single frame, thrashing cell measurement and PTY resizes. This runs
// the work at most once per scheduled frame, matching how the write path
// batches on an animation frame. The scheduler is injected so the coalescing is
// unit-testable with a fake clock, mirroring WriteCoalescer.
import type { FrameScheduler } from "./writeCoalescer";

export class FrameCoalescer {
  private readonly run: () => void;
  private readonly scheduler: FrameScheduler;
  private handle: number | null = null;
  private disposed = false;

  constructor(run: () => void, scheduler: FrameScheduler) {
    this.run = run;
    this.scheduler = scheduler;
  }

  // Requests a run on the next frame, collapsing further requests made before
  // that frame fires into the same run. A no-op after dispose.
  request(): void {
    if (this.disposed || this.handle !== null) {
      return;
    }
    this.handle = this.scheduler.schedule(() => {
      this.handle = null;
      this.run();
    });
  }

  // Cancels any pending frame and blocks further runs. Idempotent, so a double
  // dispose is safe.
  dispose(): void {
    if (this.disposed) {
      return;
    }
    if (this.handle !== null) {
      this.scheduler.cancel(this.handle);
      this.handle = null;
    }
    this.disposed = true;
  }
}
