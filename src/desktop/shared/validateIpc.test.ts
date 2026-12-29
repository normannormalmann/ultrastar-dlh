import { expect, test } from "bun:test";
import { validateIpcPayload, youtubeUrl } from "./validateIpc.ts";
import { isPreviewUrl } from "../../core/api/youtube/preview.ts";

test("rejects path-shaped cover IDs, command URLs and malformed jobs", () => {
  expect(() => validateIpcPayload("covers:get", "../../secret")).toThrow();
  expect(() => validateIpcPayload("covers:get", { apiId: 123 })).not.toThrow();
  expect(() =>
    validateIpcPayload("covers:get", { apiId: 123, songDir: "D:/Lib/Song" }),
  ).not.toThrow();
  expect(() =>
    validateIpcPayload("covers:get", { apiId: "../../secret" }),
  ).toThrow();
  expect(() =>
    validateIpcPayload("covers:get", { apiId: 123, songDir: 7 }),
  ).toThrow();
  expect(() =>
    validateIpcPayload("create:queueAdd", [{ id: "../../outside" }]),
  ).toThrow();
  expect(youtubeUrl("https://www.youtube.com/watch?v=abc")).toBe(true);
  expect(youtubeUrl("https://youtube.com.attacker.invalid/watch?v=abc")).toBe(
    false,
  );
  expect(youtubeUrl("file:///C:/secret")).toBe(false);
  expect(isPreviewUrl("https://r1.googlevideo.com/videoplayback")).toBe(true);
  expect(isPreviewUrl("https://googlevideo.com.attacker.invalid/a")).toBe(
    false,
  );
});

test("stem channels take no payload: a library root from the renderer is rejected", () => {
  for (const channel of ["stems:plan", "stems:lastPlan", "stems:start", "stems:cancel"] as const) {
    expect(() => validateIpcPayload(channel, undefined)).not.toThrow();
    expect(() => validateIpcPayload(channel, "C:/elsewhere")).toThrow();
    expect(() => validateIpcPayload(channel, { root: "C:/elsewhere" })).toThrow();
    expect(() => validateIpcPayload(channel, null)).toThrow();
  }
});

test("forgetDuplicates takes no payload", () => {
  expect(() => validateIpcPayload("library:forgetDuplicates", undefined)).not.toThrow();
  expect(() => validateIpcPayload("library:forgetDuplicates", "D:/Lib/Song")).toThrow();
});

test("forgetEntry takes exactly one folder path", () => {
  expect(() => validateIpcPayload("library:forgetEntry", "D:/Lib/Song")).not.toThrow();
  expect(() => validateIpcPayload("library:forgetEntry", undefined)).toThrow();
  expect(() => validateIpcPayload("library:forgetEntry", 42)).toThrow();
  expect(() => validateIpcPayload("library:forgetEntry", "")).toThrow();
  expect(() => validateIpcPayload("library:forgetEntry", ["a"])).toThrow();
});

test("fixOverlaps and redownload take a list of folder paths", () => {
  for (const channel of ["library:fixOverlaps", "library:redownload"] as const) {
    expect(() => validateIpcPayload(channel, ["D:/Lib/A - B"])).not.toThrow();
    expect(() => validateIpcPayload(channel, [])).not.toThrow();
    expect(() => validateIpcPayload(channel, undefined)).toThrow();
    expect(() => validateIpcPayload(channel, "D:/Lib/A - B")).toThrow();
    expect(() => validateIpcPayload(channel, [""])).toThrow();
    expect(() => validateIpcPayload(channel, [42])).toThrow();
  }
});

test("every channel the preload sends a payload on has its own check", async () => {
  // The default case accepts only undefined: a channel without a case
  // fails every call that carries data.
  const read = (rel: string) => Bun.file(new URL(rel, import.meta.url)).text();
  const [preload, validator] = await Promise.all([
    read("../preload/index.ts"),
    read("./validateIpc.ts"),
  ]);
  const cases = new Set(
    [...validator.matchAll(/case "([\w:]+)"/g)].map((m) => m[1]),
  );
  const missing = [...preload.matchAll(/invoke\(\s*"([\w:]+)"\s*,/g)]
    .map((m) => m[1])
    .filter((channel) => !cases.has(channel));
  expect(missing).toEqual([]);
});
