import { describe, expect, test } from "bun:test";
import { createCoalescer } from "./coalescer.ts";

describe("coalesced reloads", () => {
  const fakeTimers = () => {
    let now = 0;
    const queue: { at: number; fn: () => void; id: number }[] = [];
    let nextId = 1;
    return {
      timers: {
        now: () => now,
        setTimeout: (fn: () => void, ms: number) => {
          const id = nextId++;
          queue.push({ at: now + ms, fn, id });
          return id;
        },
        clearTimeout: (handle: unknown) => {
          const i = queue.findIndex((q) => q.id === handle);
          if (i >= 0) queue.splice(i, 1);
        },
      },
      advance: (ms: number) => {
        now += ms;
        for (const due of queue.filter((q) => q.at <= now)) {
          queue.splice(queue.indexOf(due), 1);
          due.fn();
        }
      },
      pending: () => queue.length,
    };
  };

  test("first request runs at once, a burst collapses into one trailing run", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    c.request();
    expect(runs).toBe(1);
    for (let i = 0; i < 10; i++) {
      clock.advance(300);
      c.request();
    }
    expect(runs).toBe(1);
    expect(clock.pending()).toBe(1);
    clock.advance(1000);
    expect(runs).toBe(2);
    // Quiet past the interval: the next request runs at once again.
    clock.advance(5000);
    c.request();
    expect(runs).toBe(3);
  });

  test("about one run per interval under a steady stream", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    for (let s = 0; s < 60; s++) {
      c.request();
      clock.advance(1000);
    }
    expect(runs).toBeGreaterThanOrEqual(14);
    expect(runs).toBeLessThanOrEqual(16);
  });

  test("cancel drops the trailing run", () => {
    const clock = fakeTimers();
    let runs = 0;
    const c = createCoalescer(() => runs++, 4000, clock.timers);
    c.request();
    c.request();
    c.cancel();
    clock.advance(10000);
    expect(runs).toBe(1);
  });
});
