// src/desktop/main/gpuLock.ts
// One GPU job at a time across the app: stem separation, song creation and
// the editor's vocal analysis each load their own models, and two of them
// side by side run out of VRAM. Electron-free so it is testable directly.

export type GpuLabel = "stems" | "create" | "vocalAnalysis";

export type WithGpu = <T>(
  label: GpuLabel,
  fn: () => Promise<T>,
  /** Aborting while still waiting drops the call: it rejects with kind Cancelled. */
  signal?: AbortSignal,
) => Promise<T>;

/**
 * Registers a hook that frees the label's idle models (an idle worker
 * process). It runs when the GPU passes to a *different* label, before that
 * label's fn starts; same-label succession stays warm. Returns unregister.
 */
export type OnGpuYield = (
  label: GpuLabel,
  hook: () => Promise<void>,
) => () => void;

export type GpuLock = { withGpu: WithGpu; onYield: OnGpuYield };

type Waiter = { label: GpuLabel; run: () => Promise<void> };

/**
 * A FIFO lock. A rejected (or synchronously throwing) fn releases the lock
 * all the same; its error reaches only its own caller.
 */
export const createGpuLock = (): GpuLock & {
  /** Label of the fn currently running, null while the GPU is free. */
  holder: () => GpuLabel | null;
} => {
  const queue: Waiter[] = [];
  const hooks = new Map<GpuLabel, Set<() => Promise<void>>>();
  let busy = false;
  let current: GpuLabel | null = null;
  /** Who used the GPU last - its models may still sit in VRAM. */
  let last: GpuLabel | null = null;

  const yieldFrom = async (label: GpuLabel): Promise<void> => {
    for (const hook of hooks.get(label) ?? []) {
      try {
        await hook();
      } catch {
        // A worker that will not shut down must not block the GPU for good.
      }
    }
  };

  const pump = async (): Promise<void> => {
    if (busy) return;
    const next = queue.shift();
    if (!next) return;
    busy = true;
    try {
      if (last !== null && last !== next.label) await yieldFrom(last);
      last = next.label;
      current = next.label;
      await next.run();
    } finally {
      current = null;
      busy = false;
      void pump();
    }
  };

  const withGpu: WithGpu = (label, fn, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject({ kind: "Cancelled" });
        return;
      }
      const onAbort = () => {
        const i = queue.indexOf(waiter);
        if (i < 0) return; // already running: the caller cancels its own work
        queue.splice(i, 1);
        reject({ kind: "Cancelled" });
      };
      const waiter: Waiter = {
        label,
        run: async () => {
          signal?.removeEventListener("abort", onAbort);
          try {
            resolve(await fn());
          } catch (error) {
            reject(error);
          }
        },
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      queue.push(waiter);
      void pump();
    });

  const onYield: OnGpuYield = (label, hook) => {
    const set = hooks.get(label) ?? new Set();
    set.add(hook);
    hooks.set(label, set);
    return () => set.delete(hook);
  };

  return { withGpu, onYield, holder: () => current };
};

/** The app-wide instance. */
export const gpuLock = createGpuLock();
export const { withGpu } = gpuLock;
