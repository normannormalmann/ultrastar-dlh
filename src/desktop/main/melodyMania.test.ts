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
  await mkdir(bundledDir, { recursive: true });
  await writeFile(join(bundledDir, "modinfo.yml"), "version: 1.0.0\n");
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
    expect(
      await readFile(join(dataDir, "Mods", "VocalsHotkeys", "modinfo.yml"), "utf8"),
    ).toContain("1.0.0");
    expect(await readFile(join(dataDir, "Settings.json"), "utf8")).toBe(
      '{"EnabledMods": []}',
    );
  });

  test("gameClosedEnablesTheMod", async () => {
    const { bundledDir, dataDir } = await setup();
    const result = await installModForApp({
      dataDir,
      bundledDir,
      isRunning: async () => false,
    });
    expect(result).toEqual({ enabled: true, gameRunning: false });
    expect(await readFile(join(dataDir, "Settings.json"), "utf8")).toContain(
      '"VocalsHotkeys"',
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
