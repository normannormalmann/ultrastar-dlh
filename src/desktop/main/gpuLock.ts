// src/desktop/main/gpuLock.ts
// One GPU job at a time across the app: stem separation, song creation and
// the editor's vocal analysis each load their own models, and two of them
// side by side run out of VRAM. Electron-free so it is testable directly.

export type GpuLabel = "stems" | "create" | "vocalAnalysis";

export type WithGpu = <T>(
  label: GpuLabel,
  fn: () => Promise<T>,
) => Promise<T>;

/**
 * A FIFO lock: each call runs after every call made before it has settled.
 * A rejected (or synchronously throwing) fn releases the lock all the same;
 * its error reaches only its own caller.
 */
export const createGpuLock = (): {
  withGpu: WithGpu;
  /** Label of the fn currently running, null while the GPU is free. */
  holder: () => GpuLabel | null;
} => {
  let tail: Promise<void> = Promise.resolve();
  let current: GpuLabel | null = null;
  const withGpu: WithGpu = (label, fn) => {
    const run = tail.then(async () => {
      current = label;
      try {
        return await fn();
      } finally {
        current = null;
      }
    });
    tail = run.then(
      () => {},
      () => {},
    );
    return run;
  };
  return { withGpu, holder: () => current };
};

/** The app-wide instance. */
export const { withGpu, holder: gpuHolder } = createGpuLock();
