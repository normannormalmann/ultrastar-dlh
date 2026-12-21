import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import {
  enableMod,
  installMod,
  MOD_NAME,
  melodyManiaDataDir,
  modStatus,
  withModEnabled,
} from "./modInstall.ts";

describe("withModEnabled", () => {
  test("emptyArrayGetsTheName", () => {
    expect(withModEnabled('{\n  "EnabledMods": [],\n  "X": 1\n}', MOD_NAME)).toBe(
      '{\n  "EnabledMods": ["VocalsHotkeys"],\n  "X": 1\n}',
    );
  });

  test("appendsInTheSameMultiLineStyle", () => {
    const src =
      '{\r\n  "EnabledMods": [\r\n    "A",\r\n    "B"\r\n  ],\r\n  "X": 1.0\r\n}';
    expect(withModEnabled(src, MOD_NAME)).toBe(
      '{\r\n  "EnabledMods": [\r\n    "A",\r\n    "B",\r\n    "VocalsHotkeys"\r\n  ],\r\n  "X": 1.0\r\n}',
    );
  });

  test("singleLineArrayWithEntries", () => {
    expect(withModEnabled('{"EnabledMods":["Other"]}', MOD_NAME)).toBe(
      '{"EnabledMods":["Other", "VocalsHotkeys"]}',
    );
  });

  test("idempotent", () => {
    const src = '{"EnabledMods": ["VocalsHotkeys"]}';
    expect(withModEnabled(src, MOD_NAME)).toBe(src);
  });

  test("missingKeyGivesNull", () => {
    expect(withModEnabled('{"X": 1}', MOD_NAME)).toBeNull();
  });

  test("resultIsValidJson", () => {
    const out = withModEnabled('{\n  "EnabledMods": [\n    "A"\n  ]\n}', MOD_NAME);
    expect(JSON.parse(out as string).EnabledMods).toEqual(["A", MOD_NAME]);
  });
});

describe("melodyManiaDataDir", () => {
  test("perPlatform", () => {
    expect(melodyManiaDataDir("win32", "C:/Users/u")).toBe(
      join("C:/Users/u", "AppData", "LocalLow", "melodymania", "Melody Mania"),
    );
    expect(melodyManiaDataDir("linux", "/home/u")).toBe(
      join("/home/u", ".config", "unity3d", "melodymania", "Melody Mania"),
    );
    expect(melodyManiaDataDir("darwin", "/Users/u")).toBeNull();
  });
});

const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "mm-"));
  const bundled = join(root, "bundled", MOD_NAME);
  await mkdir(bundled, { recursive: true });
  await writeFile(join(bundled, "modinfo.yml"), "name: Vocals\nversion: 1.0.0\n");
  await writeFile(join(bundled, "Mod.cs"), "// mod");
  const data = join(root, "data");
  return { root, bundled, data };
};

const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e);

describe("modStatus", () => {
  test("gameMissingWithoutDataDir", async () => {
    const { bundled, data } = await setup();
    expect(await run(modStatus(data, bundled))).toEqual({
      state: "gameMissing",
      enabled: false,
    });
  });

  test("notInstalledOutdatedInstalledAndEnabled", async () => {
    const { bundled, data } = await setup();
    await mkdir(data, { recursive: true });
    expect((await run(modStatus(data, bundled))).state).toBe("notInstalled");

    const mod = join(data, "Mods", MOD_NAME);
    await mkdir(mod, { recursive: true });
    await writeFile(join(mod, "modinfo.yml"), "name: Vocals\nversion: 0.9.0\n");
    expect((await run(modStatus(data, bundled))).state).toBe("outdated");

    await writeFile(join(mod, "modinfo.yml"), "name: Vocals\nversion: 1.0.0\n");
    await writeFile(join(data, "Settings.json"), '{"EnabledMods": ["VocalsHotkeys"]}');
    expect(await run(modStatus(data, bundled))).toEqual({
      state: "installed",
      enabled: true,
    });
  });
});

describe("installMod", () => {
  test("copiesOverwritesAndLeavesSiblingsAlone", async () => {
    const { bundled, data } = await setup();
    const other = join(data, "Mods", "Other");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "keep.txt"), "x");
    const mod = join(data, "Mods", MOD_NAME);
    await mkdir(mod, { recursive: true });
    await writeFile(join(mod, "modinfo.yml"), "version: 0.9.0\n");

    await run(installMod(data, bundled));

    expect((await readdir(mod)).sort()).toEqual(["Mod.cs", "modinfo.yml"]);
    expect(await readFile(join(mod, "modinfo.yml"), "utf8")).toContain("1.0.0");
    expect(await readFile(join(other, "keep.txt"), "utf8")).toBe("x");
  });
});

describe("enableMod", () => {
  test("enablesWithOneTimeBackup", async () => {
    const { data } = await setup();
    await mkdir(data, { recursive: true });
    const original = '{\r\n  "EnabledMods": [],\r\n  "X": 1\r\n}';
    await writeFile(join(data, "Settings.json"), original);

    expect(await run(enableMod(data))).toBe(true);
    expect(await readFile(join(data, "Settings.json"), "utf8")).toContain('"VocalsHotkeys"');
    expect(await readFile(join(data, "Settings.json.bak-dlh"), "utf8")).toBe(original);

    await writeFile(join(data, "Settings.json"), '{"EnabledMods": []}');
    expect(await run(enableMod(data))).toBe(true);
    // The first backup (the user's original) is never overwritten.
    expect(await readFile(join(data, "Settings.json.bak-dlh"), "utf8")).toBe(original);
  });

  test("falseWhenKeyMissingOrFileAbsent", async () => {
    const { data } = await setup();
    await mkdir(data, { recursive: true });
    expect(await run(enableMod(data))).toBe(false);
    await writeFile(join(data, "Settings.json"), '{"X": 1}');
    expect(await run(enableMod(data))).toBe(false);
    expect(await readFile(join(data, "Settings.json"), "utf8")).toBe('{"X": 1}');
  });
});
