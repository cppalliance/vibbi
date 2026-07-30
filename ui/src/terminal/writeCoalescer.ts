// Coalesces a burst of PTY output into one terminal write per animation frame.
//
// The panel receives PTY output as many small chunks; writing each straight to
// xterm forces a layout/render pass per chunk and thrashes under high-throughput
// output (a `cat` of a large file). This batcher accumulates chunks and flushes
// them concatenated, in arrival order, once per scheduled frame - matching how
// VS Code drains its terminal data buffer on an animation frame.
//
// Chunks are `Uint8Array`s so bytes pass through untouched: concatenating raw
// bytes never splits a multi-byte UTF-8 sequence, and xterm keeps its decoder
// state across writes. The scheduler is injected so the logic is unit-testable
// with a fake clock, with no real terminal or `requestAnimationFrame`.

// Abstracts the animation-frame callback the coalescer flushes on, so tests can
// drive frames deterministically. Production wires it to `requestAnimationFrame`.
export interface FrameScheduler {
  schedule(callback: () => void): number;
  cancel(handle: number): void;
}

// The production scheduler, backed by the browser's animation frame.
export const rafScheduler: FrameScheduler = {
  schedule(callback: () => void): number {
    return requestAnimationFrame(callback);
  },
  cancel(handle: number): void {
    cancelAnimationFrame(handle);
  },
};

// Concatenates byte chunks into a single buffer, preserving order.
function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.length;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.length;
  }
  return merged;
}

export class WriteCoalescer {
  private readonly flushChunk: (data: Uint8Array) => void;
  private readonly scheduler: FrameScheduler;
  private buffer: Uint8Array[] = [];
  private handle: number | null = null;
  private disposed = false;

  constructor(flush: (data: Uint8Array) => void, scheduler: FrameScheduler) {
    this.flushChunk = flush;
    this.scheduler = scheduler;
  }

  // Queues a chunk and schedules a flush on the next frame if one is not already
  // pending. A no-op after dispose so no write can outlive the terminal.
  push(chunk: Uint8Array): void {
    if (this.disposed) {
      return;
    }
    this.buffer.push(chunk);
    if (this.handle === null) {
      this.handle = this.scheduler.schedule(() => {
        this.handle = null;
        this.flush();
      });
    }
  }

  // Flushes the pending buffer, if any, as one concatenated write.
  private flush(): void {
    if (this.buffer.length === 0) {
      return;
    }
    const merged = concatBytes(this.buffer);
    this.buffer = [];
    this.flushChunk(merged);
  }

  // Cancels any scheduled frame, drains the pending buffer, and blocks further
  // writes. Idempotent, so a double dispose is safe.
  dispose(): void {
    if (this.disposed) {
      return;
    }
    if (this.handle !== null) {
      this.scheduler.cancel(this.handle);
      this.handle = null;
    }
    this.flush();
    this.disposed = true;
  }
}
