import { describe, expect, it } from "vitest";

import { FrameCoalescer } from "./frameCoalescer";
import { type FrameScheduler } from "./writeCoalescer";

// A fake scheduler that records scheduled callbacks so a test can run frames
// deterministically, standing in for `requestAnimationFrame`.
class FakeScheduler implements FrameScheduler {
  private readonly callbacks = new Map<number, () => void>();
  private nextHandle = 1;

  schedule(callback: () => void): number {
    const handle = this.nextHandle;
    this.nextHandle += 1;
    this.callbacks.set(handle, callback);
    return handle;
  }

  cancel(handle: number): void {
    this.callbacks.delete(handle);
  }

  // The number of frames currently scheduled and not yet run or cancelled.
  get pending(): number {
    return this.callbacks.size;
  }

  // Runs and clears every scheduled callback once, mirroring one frame tick.
  tick(): void {
    const due = [...this.callbacks.values()];
    this.callbacks.clear();
    for (const callback of due) {
      callback();
    }
  }
}

describe("FrameCoalescer", () => {
  it("defers the run to the next frame", () => {
    const scheduler = new FakeScheduler();
    let runs = 0;
    const coalescer = new FrameCoalescer(() => {
      runs += 1;
    }, scheduler);

    coalescer.request();

    expect(runs).toBe(0);
    expect(scheduler.pending).toBe(1);
  });

  it("collapses a burst of requests into a single run per frame", () => {
    const scheduler = new FakeScheduler();
    let runs = 0;
    const coalescer = new FrameCoalescer(() => {
      runs += 1;
    }, scheduler);

    coalescer.request();
    coalescer.request();
    coalescer.request();
    expect(scheduler.pending).toBe(1);
    scheduler.tick();

    expect(runs).toBe(1);
    expect(scheduler.pending).toBe(0);
  });

  it("schedules a fresh frame for a request made after a run", () => {
    const scheduler = new FakeScheduler();
    let runs = 0;
    const coalescer = new FrameCoalescer(() => {
      runs += 1;
    }, scheduler);

    coalescer.request();
    scheduler.tick();
    coalescer.request();
    scheduler.tick();

    expect(runs).toBe(2);
  });

  it("cancels a pending frame on dispose", () => {
    const scheduler = new FakeScheduler();
    let runs = 0;
    const coalescer = new FrameCoalescer(() => {
      runs += 1;
    }, scheduler);

    coalescer.request();
    coalescer.dispose();
    scheduler.tick();

    expect(runs).toBe(0);
    expect(scheduler.pending).toBe(0);
  });

  it("ignores requests after dispose", () => {
    const scheduler = new FakeScheduler();
    let runs = 0;
    const coalescer = new FrameCoalescer(() => {
      runs += 1;
    }, scheduler);

    coalescer.dispose();
    coalescer.request();
    scheduler.tick();

    expect(runs).toBe(0);
    expect(scheduler.pending).toBe(0);
  });
});
