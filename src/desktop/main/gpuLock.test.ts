import { expect, test } from "bun:test";
import { createGpuLock } from "./gpuLock.ts";

const deferred = () => {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const tick = () => new Promise((r) => setTimeout(r, 5));

test("gpuLockSerializes: the second fn starts only after the first resolved", async () => {
  const { withGpu } = createGpuLock();
  const log: string[] = [];
  const first = deferred();
  const a = withGpu("stems", async () => {
    log.push("a:start");
    await first.promise;
    log.push("a:end");
    return 1;
  });
  const b = withGpu("create", async () => {
    log.push("b:start");
    return 2;
  });
  await tick();
  expect(log).toEqual(["a:start"]);
  first.resolve();
  expect(await a).toBe(1);
  expect(await b).toBe(2);
  expect(log).toEqual(["a:start", "a:end", "b:start"]);
});

test("runs waiting fns in FIFO order", async () => {
  const { withGpu } = createGpuLock();
  const log: string[] = [];
  const gate = deferred();
  const runs = [
    withGpu("stems", async () => {
      await gate.promise;
      log.push("1");
    }),
    withGpu("vocalAnalysis", async () => {
      log.push("2");
    }),
    withGpu("create", async () => {
      log.push("3");
    }),
  ];
  gate.resolve();
  await Promise.all(runs);
  expect(log).toEqual(["1", "2", "3"]);
});

test("a rejected fn releases the lock and its rejection reaches the caller", async () => {
  const { withGpu, holder } = createGpuLock();
  const failing = withGpu("stems", async () => {
    throw new Error("boom");
  });
  const next = withGpu("create", async () => holder());
  await expect(failing).rejects.toThrow("boom");
  expect(await next).toBe("create");
  expect(holder()).toBeNull();
});

test("a synchronous throw inside fn also releases the lock", async () => {
  const { withGpu } = createGpuLock();
  const failing = withGpu("stems", () => {
    throw new Error("sync");
  });
  await expect(failing).rejects.toThrow("sync");
  expect(await withGpu("create", async () => "ok")).toBe("ok");
});

test("the yield hook of the previous label fires before a different label runs", async () => {
  const { withGpu, onYield } = createGpuLock();
  const log: string[] = [];
  onYield("stems", async () => {
    log.push("release stems");
  });
  onYield("create", async () => {
    log.push("release create");
  });
  await withGpu("stems", async () => {
    log.push("stems 1");
  });
  await withGpu("stems", async () => {
    log.push("stems 2");
  });
  await withGpu("create", async () => {
    log.push("create");
  });
  expect(log).toEqual(["stems 1", "stems 2", "release stems", "create"]);
});

test("same-label succession stays warm, also when queued back to back", async () => {
  const { withGpu, onYield } = createGpuLock();
  let released = 0;
  onYield("stems", async () => {
    released++;
  });
  await Promise.all([
    withGpu("stems", async () => {}),
    withGpu("stems", async () => {}),
    withGpu("stems", async () => {}),
  ]);
  expect(released).toBe(0);
});

test("a failing yield hook does not block the next job", async () => {
  const { withGpu, onYield } = createGpuLock();
  onYield("create", async () => {
    throw new Error("shutdown failed");
  });
  await withGpu("create", async () => {});
  expect(await withGpu("stems", async () => "ran")).toBe("ran");
});

test("an aborted waiter leaves the queue at once with kind Cancelled", async () => {
  const { withGpu } = createGpuLock();
  let release!: () => void;
  const busy = withGpu(
    "vocalAnalysis",
    () =>
      new Promise<void>((r) => {
        release = r;
      }),
  );
  const controller = new AbortController();
  let ran = false;
  const waiting = withGpu(
    "stems",
    async () => {
      ran = true;
    },
    controller.signal,
  );
  controller.abort();
  await expect(waiting).rejects.toEqual({ kind: "Cancelled" });
  release();
  await busy;
  expect(ran).toBe(false);
  // An already aborted signal never runs either.
  await expect(
    withGpu("stems", async () => {}, controller.signal),
  ).rejects.toEqual({ kind: "Cancelled" });
});
