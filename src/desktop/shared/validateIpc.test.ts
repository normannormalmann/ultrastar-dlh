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

test("fixOverlaps, fixVideoGap and redownload take a list of folder paths", () => {
  for (const channel of [
    "library:fixOverlaps",
    "library:fixVideoGap",
    "library:redownload",
  ] as const) {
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

test("editor:close takes one folder path", () => {
  expect(() => validateIpcPayload("editor:close", "D:/Lib/Song")).not.toThrow();
  expect(() => validateIpcPayload("editor:close", undefined)).toThrow();
  expect(() => validateIpcPayload("editor:close", 42)).toThrow();
  expect(() => validateIpcPayload("editor:close", "")).toThrow();
});

test("usdbUpdates:start takes a scope and the auto-apply switch", () => {
  const ok = (v: unknown) =>
    expect(() => validateIpcPayload("usdbUpdates:start", v)).not.toThrow();
  const bad = (v: unknown) =>
    expect(() => validateIpcPayload("usdbUpdates:start", v)).toThrow();
  ok({ scope: "all", autoApply: true });
  ok({ scope: ["D:/Lib/A - B"], autoApply: false, recheck: true });
  ok({ scope: [], autoApply: true });
  bad(undefined);
  bad({ scope: "all" });
  bad({ scope: "some", autoApply: true });
  bad({ scope: [""], autoApply: true });
  bad({ scope: [42], autoApply: true });
  bad({ scope: "all", autoApply: "yes" });
  bad({ scope: "all", autoApply: true, recheck: 1 });
});

test("usdbUpdates list, applied and cancel take no payload", () => {
  for (const channel of [
    "usdbUpdates:cancel",
    "usdbUpdates:list",
    "usdbUpdates:applied",
  ] as const) {
    expect(() => validateIpcPayload(channel, undefined)).not.toThrow();
    expect(() => validateIpcPayload(channel, "x")).toThrow();
  }
});

test("usdbUpdates:detail takes one result key", () => {
  expect(() => validateIpcPayload("usdbUpdates:detail", "r1|A/B|42")).not.toThrow();
  expect(() => validateIpcPayload("usdbUpdates:detail", "")).toThrow();
  expect(() => validateIpcPayload("usdbUpdates:detail", ["k"])).toThrow();
  expect(() => validateIpcPayload("usdbUpdates:detail", undefined)).toThrow();
});

test("usdbUpdates apply and keepLocal take a list of result keys", () => {
  for (const channel of [
    "usdbUpdates:apply",
    "usdbUpdates:applyWithMedia",
    "usdbUpdates:keepLocal",
  ] as const) {
    expect(() => validateIpcPayload(channel, ["k1", "k2"])).not.toThrow();
    expect(() => validateIpcPayload(channel, [])).not.toThrow();
    expect(() => validateIpcPayload(channel, "k1")).toThrow();
    expect(() => validateIpcPayload(channel, [""])).toThrow();
    expect(() => validateIpcPayload(channel, [7])).toThrow();
    expect(() => validateIpcPayload(channel, undefined)).toThrow();
  }
});

test("usdbUpdates:undo takes one result key or all", () => {
  expect(() => validateIpcPayload("usdbUpdates:undo", "k1")).not.toThrow();
  expect(() => validateIpcPayload("usdbUpdates:undo", "all")).not.toThrow();
  expect(() => validateIpcPayload("usdbUpdates:undo", "")).toThrow();
  expect(() => validateIpcPayload("usdbUpdates:undo", ["k1"])).toThrow();
  expect(() => validateIpcPayload("usdbUpdates:undo", undefined)).toThrow();
});

test("trash:list takes a root id", () => {
  expect(() => validateIpcPayload("trash:list", undefined)).toThrow();
  expect(() => validateIpcPayload("trash:list", { rootId: "r1" })).not.toThrow();
  expect(() => validateIpcPayload("trash:list", { rootId: "" })).toThrow();
  expect(() => validateIpcPayload("trash:list", "r1")).toThrow();
  expect(() => validateIpcPayload("trash:list", { rootId: 1 })).toThrow();
});

test("trash:restore takes a root id and operation ids", () => {
  const ok = (v: unknown) =>
    expect(() => validateIpcPayload("trash:restore", v)).not.toThrow();
  const bad = (v: unknown) =>
    expect(() => validateIpcPayload("trash:restore", v)).toThrow();
  ok({ rootId: "r1", opIds: ["op1", "op2"] });
  bad({ rootId: "r1", opIds: "all" });
  bad({ rootId: "r1", opIds: [] });
  bad({ rootId: "r1", opIds: [""] });
  bad({ rootId: "r1", opIds: [3] });
  bad({ rootId: "", opIds: ["op1"] });
  bad({ opIds: ["op1"] });
  bad(undefined);
});

test("trash:delete takes a root id and operation ids or all", () => {
  const ok = (v: unknown) =>
    expect(() => validateIpcPayload("trash:delete", v)).not.toThrow();
  const bad = (v: unknown) =>
    expect(() => validateIpcPayload("trash:delete", v)).toThrow();
  ok({ rootId: "r1", opIds: ["op1"] });
  ok({ rootId: "r1", opIds: "all" });
  bad({ rootId: "r1", opIds: "some" });
  bad({ rootId: "r1", opIds: [] });
  bad({ rootId: "r1", opIds: [""] });
  bad({ rootId: "r1" });
  bad("r1");
});

test("the removed USDB check channels are gone", async () => {
  const { INVOKE_CHANNELS } = await import("./ipcContract.ts");
  expect(INVOKE_CHANNELS as readonly string[]).not.toContain("library:usdbCheck");
  expect(INVOKE_CHANNELS as readonly string[]).not.toContain("library:usdbApply");
});

test("onboarding:seen takes only the three known steps", () => {
  for (const what of ["welcome", "whatsNew", "tour"])
    expect(() => validateIpcPayload("onboarding:seen", what)).not.toThrow();
  for (const bad of [undefined, "", "other", { what: "tour" }])
    expect(() => validateIpcPayload("onboarding:seen", bad)).toThrow();
});
