// src/desktop/shared/coalescer.ts
// Collapses bursts of requests into at most one run per interval, the last
// request never lost (trailing run). Shared by the main process (list-changed
// events of the USDB run) and the renderer (list reloads while it runs).

/** Timer functions, injectable for tests. */
export type Timers = {
  now: () => number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

/**
 * Runs `task` at most once per `intervalMs`: the first request runs at once,
 * later ones within the interval collapse into one trailing run.
 */
export const createCoalescer = (
  task: () => void,
  intervalMs: number,
  timers: Timers,
) => {
  let last = Number.NEGATIVE_INFINITY;
  let pending: unknown = null;
  const run = () => {
    pending = null;
    last = timers.now();
    task();
  };
  return {
    request: (): void => {
      if (pending !== null) return;
      const wait = last + intervalMs - timers.now();
      if (wait <= 0) run();
      else pending = timers.setTimeout(run, wait);
    },
    /** Drops a trailing run that is still waiting. */
    cancel: (): void => {
      if (pending !== null) timers.clearTimeout(pending);
      pending = null;
    },
  };
};

/** The real clock and timers, in main and renderer alike. */
export const systemTimers: Timers = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};
