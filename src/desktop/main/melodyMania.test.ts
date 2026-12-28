import { describe, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

mock.module("electron", () => ({
  app: { isPackaged: false, getAppPath: () => "." },
}));

const { installModForApp } = await import("./melodyMania.ts");

const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "mm-app-"));
  const bundledDir = join(root, "bundled");
  for (const name of ["VocalsHotkeys", "VocalsMidi"]) {
    await mkdir(join(bundledDir, name), { recursive: true });
    await writeFile(join(bundledDir, name, "modinfo.yml"), "version: 1.0.0\n");
  }
  const dataDir = join(root, "data");
  await mkdir(dataDir, { recursive: true });
  await writeFile(join(dataDir, "Settings.json"), '{"EnabledMods": []}');
  return { bundledDir, dataDir };
};

describe("installModForApp", () => {
  test("gameRunningCopiesButLeavesSettingsAlone", async () => {
    const { bundledDir, dataDir } = await setup();
    const result = await installModForApp({
      dataDir,
      bundledDir,
      isRunning: async () => true,
    });
    expect(result).toEqual({ enabled: false, gameRunning: true });
    for (const name of ["VocalsHotkeys", "VocalsMidi"]) {
      expect(await readFile(join(dataDir, "Mods", name, "modinfo.yml"), "utf8")).toContain(
        "1.0.0",
      );
    }
    expect(await readFile(join(dataDir, "Settings.json"), "utf8")).toBe(
      '{"EnabledMods": []}',
    );
  });

  test("gameClosedEnablesBothMods", async () => {
    const { bundledDir, dataDir } = await setup();
    const result = await installModForApp({
      dataDir,
      bundledDir,
      isRunning: async () => false,
    });
    expect(result).toEqual({ enabled: true, gameRunning: false });
    expect(JSON.parse(await readFile(join(dataDir, "Settings.json"), "utf8")).EnabledMods).toEqual(
      ["VocalsHotkeys", "VocalsMidi"],
    );
  });

  test("gameMissingRejects", async () => {
    const { bundledDir } = await setup();
    await expect(
      installModForApp({
        dataDir: join(bundledDir, "nope"),
        bundledDir,
        isRunning: async () => false,
      }),
    ).rejects.toThrow("melodyManiaMissing");
  });
});

const { isMelodyManiaRunning } = await import("./melodyMania.ts");

describe("isMelodyManiaRunning", () => {
  test("failedProbeCountsAsRunning", async () => {
    // A probe that cannot run must not let the app edit a live game's settings.
    expect(await isMelodyManiaRunning("win32", async () => null)).toBe(true);
    expect(await isMelodyManiaRunning("linux", async () => null)).toBe(true);
  });

  test("probeResults", async () => {
    expect(
      await isMelodyManiaRunning("win32", async () => ({
        code: 0,
        stdout: "Melody Mania.exe  17136 Console  1  1.425.408 K",
      })),
    ).toBe(true);
    expect(
      await isMelodyManiaRunning("win32", async () => ({
        code: 0,
        stdout: "INFO: No tasks are running which match the specified criteria.",
      })),
    ).toBe(false);
    expect(
      await isMelodyManiaRunning("linux", async () => ({ code: 1, stdout: "" })),
    ).toBe(false);
    expect(
      await isMelodyManiaRunning("linux", async () => ({ code: 0, stdout: "123" })),
    ).toBe(true);
  });
});
