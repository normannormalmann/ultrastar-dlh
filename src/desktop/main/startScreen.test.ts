import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyOnboardingSeen,
  compareVersions,
  decideStartScreen,
  decideStartScreenSafely,
  profileExistedIn,
  realAppVersion,
} from "./startScreen.ts";

const decide = (
  over: Partial<Parameters<typeof decideStartScreen>[0]> = {},
) =>
  decideStartScreen({
    appVersion: "1.10.0",
    profileExisted: true,
    config: {},
    whatsNewVersions: ["1.10.0"],
    ...over,
  });

test("fresh profile → welcome", () => {
  expect(decide({ profileExisted: false, config: null })).toEqual({
    kind: "welcome",
  });
});

test("welcome pending survives a quit", () => {
  expect(decide({ config: { welcomePending: true } })).toEqual({
    kind: "welcome",
  });
});

test("upgrade from 1.9 without lastSeenVersion → whats new", () => {
  expect(decide({ config: {} })).toEqual({
    kind: "whatsNew",
    version: "1.10.0",
  });
});

test("upgrade from 1.9 with a missing config file still → whats new", () => {
  // downloaded.json made the profile count as existing.
  expect(decide({ config: null })).toEqual({
    kind: "whatsNew",
    version: "1.10.0",
  });
});

test("already seen → nothing", () => {
  expect(decide({ config: { lastSeenVersion: "1.10.0" } })).toBeNull();
});

test("patch without entry after seeing minor → nothing", () => {
  expect(
    decide({ appVersion: "1.10.1", config: { lastSeenVersion: "1.10.0" } }),
  ).toBeNull();
});

test("jump to patch shows the minor entry", () => {
  expect(
    decide({ appVersion: "1.10.1", config: { lastSeenVersion: "1.9.0" } }),
  ).toEqual({ kind: "whatsNew", version: "1.10.0" });
});

test("entry newer than the app is ignored", () => {
  expect(
    decide({
      whatsNewVersions: ["1.10.0", "1.11.0"],
      config: { lastSeenVersion: "1.9.0" },
    }),
  ).toEqual({ kind: "whatsNew", version: "1.10.0" });
});

test("the newest fitting entry wins, whatever the key order", () => {
  expect(
    decide({
      appVersion: "1.12.0",
      whatsNewVersions: ["1.12.0", "1.10.0", "1.11.0"],
      config: { lastSeenVersion: "1.9.0" },
    }),
  ).toEqual({ kind: "whatsNew", version: "1.12.0" });
});

test("semver not string compare", () => {
  expect(compareVersions("1.9.0", "1.10.0")).toBeLessThan(0);
  expect(
    decide({ appVersion: "1.10.0", config: { lastSeenVersion: "1.9.0" } }),
  ).toEqual({ kind: "whatsNew", version: "1.10.0" });
});

test("a prerelease suffix compares by its numbers", () => {
  expect(compareVersions("1.10.0-beta.1", "1.10.0")).toBe(0);
  expect(compareVersions("2.0.0", "1.99.99")).toBeGreaterThan(0);
});

test("a hand-edited lastSeenVersion that is no version counts as missing", () => {
  for (const lastSeenVersion of [42, 1.9, "abc", "", null, {}] as unknown[])
    expect(
      decide({ config: { lastSeenVersion } as { lastSeenVersion?: string } }),
    ).toEqual({ kind: "whatsNew", version: "1.10.0" });
});

test("a start decision that throws falls back to no start screen", () => {
  const config = {
    get lastSeenVersion(): string {
      throw new Error("broken");
    },
  };
  expect(
    decideStartScreenSafely({
      appVersion: "1.10.0",
      profileExisted: true,
      config,
      whatsNewVersions: ["1.10.0"],
    }),
  ).toBeNull();
});

test("welcome seen without a loaded config writes only the onboarding fields", () => {
  // saveConfig merges with the file: stored settings stay as they are.
  expect(applyOnboardingSeen(null, "welcome", "1.10.0")).toEqual({
    welcomePending: false,
    lastSeenVersion: "1.10.0",
  } as never);
});

test("whats new seen only marks the version seen", () => {
  const config = { downloadDir: "D:/Songs", browser: "edge", tourDone: true };
  expect(applyOnboardingSeen(config, "whatsNew", "1.10.0")).toEqual({
    ...config,
    lastSeenVersion: "1.10.0",
  });
});

test("tour seen sets tourDone and nothing else", () => {
  const config = {
    downloadDir: "D:/Songs",
    browser: "edge",
    lastSeenVersion: "1.9.0",
  };
  expect(applyOnboardingSeen(config, "tour", "1.10.0")).toEqual({
    ...config,
    tourDone: true,
  });
});

test("an unpackaged run reporting Electron's version has no real app version", () => {
  expect(
    realAppVersion({ isPackaged: false, appVersion: "45.0.0", electronVersion: "45.0.0" }),
  ).toBeNull();
  expect(
    realAppVersion({ isPackaged: false, appVersion: "1.10.0", electronVersion: "45.0.0" }),
  ).toBe("1.10.0");
  expect(
    realAppVersion({ isPackaged: true, appVersion: "45.0.0", electronVersion: "45.0.0" }),
  ).toBe("45.0.0");
});

test("without a real app version, closing a start screen stores no version", () => {
  const config = { downloadDir: "D:/Songs", browser: "edge", welcomePending: true };
  expect(applyOnboardingSeen(config, "welcome", null)).toEqual({
    ...config,
    welcomePending: false,
  });
  expect(applyOnboardingSeen(config, "whatsNew", null)).toEqual(config);
});

let dir = "";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "start-screen-"));
});
afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

const profile = async (files: Record<string, string>): Promise<boolean> => {
  const sub = await mkdtemp(join(dir, "p-"));
  for (const [name, text] of Object.entries(files))
    await writeFile(join(sub, name), text);
  return profileExistedIn(join(sub, "config.json"), join(sub, "downloaded.json"));
};

test("profile existed: neither file → false", async () => {
  expect(await profile({})).toBe(false);
});

test("profile existed: empty downloaded.json alone → false", async () => {
  expect(await profile({ "downloaded.json": "[]" })).toBe(false);
  expect(await profile({ "downloaded.json": "" })).toBe(false);
});

test("profile existed: config.json → true", async () => {
  expect(await profile({ "config.json": "{}" })).toBe(true);
});

test("profile existed: downloaded.json with entries → true", async () => {
  expect(await profile({ "downloaded.json": '[{"apiId":1}]' })).toBe(true);
});

test("profile existed: unreadable downloaded.json counts as existing", async () => {
  expect(await profile({ "downloaded.json": "{broken" })).toBe(true);
});
