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
