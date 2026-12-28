import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import {
  enableMod,
  installMod,
  MOD_NAMES,
  melodyManiaDataDir,
  modStatus,
  withModEnabled,
} from "./modInstall.ts";

const [HOTKEYS, BRIDGE] = MOD_NAMES;

describe("withModEnabled", () => {
  test("emptyArrayGetsTheName", () => {
    expect(withModEnabled('{\n  "EnabledMods": [],\n  "X": 1\n}', HOTKEYS)).toBe(
      '{\n  "EnabledMods": ["VocalsHotkeys"],\n  "X": 1\n}',
    );
  });

  test("appendsInTheSameMultiLineStyle", () => {
    const src =
      '{\r\n  "EnabledMods": [\r\n    "A",\r\n    "B"\r\n  ],\r\n  "X": 1.0\r\n}';
    expect(withModEnabled(src, HOTKEYS)).toBe(
      '{\r\n  "EnabledMods": [\r\n    "A",\r\n    "B",\r\n    "VocalsHotkeys"\r\n  ],\r\n  "X": 1.0\r\n}',
    );
  });

  test("singleLineArrayWithEntries", () => {
    expect(withModEnabled('{"EnabledMods":["Other"]}', HOTKEYS)).toBe(
      '{"EnabledMods":["Other", "VocalsHotkeys"]}',
    );
  });

  test("idempotent", () => {
    const src = '{"EnabledMods": ["VocalsHotkeys"]}';
    expect(withModEnabled(src, HOTKEYS)).toBe(src);
  });

  test("missingKeyGivesNull", () => {
    expect(withModEnabled('{"X": 1}', HOTKEYS)).toBeNull();
  });

  test("resultIsValidJson", () => {
    const out = withModEnabled('{\n  "EnabledMods": [\n    "A"\n  ]\n}', HOTKEYS);
    expect(JSON.parse(out as string).EnabledMods).toEqual(["A", HOTKEYS]);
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

/** A bundle with both mods at version 1.0.0, and an empty data folder path. */
const setup = async () => {
  const root = await mkdtemp(join(tmpdir(), "mm-"));
  const bundled = join(root, "bundled");
  for (const name of MOD_NAMES) {
    await mkdir(join(bundled, name), { recursive: true });
    await writeFile(join(bundled, name, "modinfo.yml"), `name: ${name}\nversion: 1.0.0\n`);
    await writeFile(join(bundled, name, `${name}.cs`), "// mod");
  }
  const data = join(root, "data");
  return { root, bundled, data };
};

const installed = async (data: string, name: string, version: string) => {
  const mod = join(data, "Mods", name);
  await mkdir(mod, { recursive: true });
  await writeFile(join(mod, "modinfo.yml"), `name: ${name}\nversion: ${version}\n`);
  return mod;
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

    await installed(data, HOTKEYS, "0.9.0");
    await installed(data, BRIDGE, "1.0.0");
    expect((await run(modStatus(data, bundled))).state).toBe("outdated");

    await installed(data, HOTKEYS, "1.0.0");
    await writeFile(join(data, "Settings.json"), '{"EnabledMods": ["VocalsHotkeys", "VocalsMidi"]}');
    expect(await run(modStatus(data, bundled))).toEqual({
      state: "installed",
      enabled: true,
    });
  });

  test("anUpdateThatAddsTheBridgeCountsAsNotInstalled", async () => {
    // Installed by 1.7.x: only VocalsHotkeys, current and enabled.
    const { bundled, data } = await setup();
    await installed(data, HOTKEYS, "1.0.0");
    await writeFile(join(data, "Settings.json"), '{"EnabledMods": ["VocalsHotkeys"]}');
    expect(await run(modStatus(data, bundled))).toEqual({
      state: "notInstalled",
      enabled: false,
    });
  });
});

describe("installMod", () => {
  test("copiesBothOverwritesAndLeavesSiblingsAlone", async () => {
    const { bundled, data } = await setup();
    const other = join(data, "Mods", "Other");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "keep.txt"), "x");
    await installed(data, HOTKEYS, "0.9.0");

    await run(installMod(data, bundled));

    for (const name of MOD_NAMES) {
      const mod = join(data, "Mods", name);
      expect((await readdir(mod)).sort()).toEqual([`${name}.cs`, "modinfo.yml"]);
      expect(await readFile(join(mod, "modinfo.yml"), "utf8")).toContain("1.0.0");
    }
    expect(await readFile(join(other, "keep.txt"), "utf8")).toBe("x");
  });

  test("removesFilesAnOlderVersionLeftBehind", async () => {
    // The game compiles every .cs file in a mod folder, so a file the new
    // version no longer ships would still be compiled.
    const { bundled, data } = await setup();
    const mod = await installed(data, HOTKEYS, "0.9.0");
    await writeFile(join(mod, "Stale.cs"), "// gone in 1.0.0");

    await run(installMod(data, bundled));

    expect((await readdir(mod)).sort()).toEqual([`${HOTKEYS}.cs`, "modinfo.yml"]);
  });
});

describe("enableMod", () => {
  test("enablesWithOneTimeBackup", async () => {
    const { data } = await setup();
    await mkdir(data, { recursive: true });
    const original = '{\r\n  "EnabledMods": [],\r\n  "X": 1\r\n}';
    await writeFile(join(data, "Settings.json"), original);

    expect(await run(enableMod(data))).toBe(true);
    expect(JSON.parse(await readFile(join(data, "Settings.json"), "utf8")).EnabledMods).toEqual([
      ...MOD_NAMES,
    ]);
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
