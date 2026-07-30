import { describe, expect, it } from "vitest";

import { WriteCoalescer, type FrameScheduler } from "./writeCoalescer";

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

function bytes(...values: number[]): Uint8Array {
  return new Uint8Array(values);
}

describe("WriteCoalescer", () => {
  it("holds chunks until the next frame", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1, 2));
    coalescer.push(bytes(3));

    expect(flushed).toHaveLength(0);
    expect(scheduler.pending).toBe(1);
  });

  it("flushes chunks concatenated in order on the next frame", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1, 2));
    coalescer.push(bytes(3));
    coalescer.push(bytes(4, 5, 6));
    scheduler.tick();

    expect(flushed).toHaveLength(1);
    const [first] = flushed;
    if (!first) {
      throw new Error("expected one flush");
    }
    expect(Array.from(first)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("coalesces a burst into a single write per frame", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1));
    coalescer.push(bytes(2));
    coalescer.push(bytes(3));
    scheduler.tick();

    expect(flushed).toHaveLength(1);
    expect(scheduler.pending).toBe(0);
  });

  it("schedules a fresh frame for chunks pushed after a flush", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1));
    scheduler.tick();
    coalescer.push(bytes(2));
    scheduler.tick();

    expect(flushed.map((chunk) => Array.from(chunk))).toEqual([[1], [2]]);
  });

  it("flushes the pending buffer and cancels the frame on dispose", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1, 2));
    coalescer.push(bytes(3));
    coalescer.dispose();

    expect(scheduler.pending).toBe(0);
    expect(flushed).toHaveLength(1);
    const [first] = flushed;
    if (!first) {
      throw new Error("expected one flush");
    }
    expect(Array.from(first)).toEqual([1, 2, 3]);
  });

  it("does not write after dispose when a frame was pending", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.push(bytes(1));
    coalescer.dispose();
    flushed.length = 0;
    scheduler.tick();

    expect(flushed).toHaveLength(0);
  });

  it("ignores pushes after dispose", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.dispose();
    coalescer.push(bytes(9));
    scheduler.tick();

    expect(flushed).toHaveLength(0);
    expect(scheduler.pending).toBe(0);
  });

  it("does not flush an empty buffer on dispose", () => {
    const scheduler = new FakeScheduler();
    const flushed: Uint8Array[] = [];
    const coalescer = new WriteCoalescer((data) => flushed.push(data), scheduler);

    coalescer.dispose();

    expect(flushed).toHaveLength(0);
  });
});
