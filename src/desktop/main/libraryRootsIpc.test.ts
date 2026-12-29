import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { Effect } from "effect";
import {
  entryDir,
  normalizeLibraryConfig,
} from "../../core/library/libraryRoots.ts";
import type { DownloadedEntry } from "../../core/storage/downloaded.ts";
import { getCacheDir, resolveDataFilePath } from "../../core/storage/paths.ts";
import { errorCodeOf } from "../shared/appErrors.ts";
import { validateIpcPayload } from "../shared/validateIpc.ts";

let base = "";
/** What the next folder dialog returns. */
let picked: string | null = null;

mock.module("electron", () => ({
  app: {
    getVersion: () => "0.0.0-test",
    getPath: () => join(base, "userData"),
  },
  dialog: {
    showOpenDialog: async () =>
      picked === null
        ? { canceled: true, filePaths: [] }
        : { canceled: false, filePaths: [picked] },
  },
  shell: { openPath: async () => "" },
  BrowserWindow: { getAllWindows: () => [] },
}));

const { state, reloadDownloadedEntries } = await import("./state.ts");
const { loadConfig } = await import("../../core/storage/config.ts");
const roots = await import("./libraryRootsIpc.ts");
const { handlers } = await import("./ipc.ts");

const previous = {
  root: process.env.ULTRASTAR_DATA_ROOT,
  name: process.env.ULTRASTAR_APP_NAME,
};
let first = "";
let second = "";

beforeAll(async () => {
  base = await mkdtemp(join(tmpdir(), "library-roots-ipc-"));
  process.env.ULTRASTAR_DATA_ROOT = join(base, "data");
  process.env.ULTRASTAR_APP_NAME = "library-roots-ipc-test";
});

afterAll(async () => {
  if (previous.root === undefined) delete process.env.ULTRASTAR_DATA_ROOT;
  else process.env.ULTRASTAR_DATA_ROOT = previous.root;
  if (previous.name === undefined) delete process.env.ULTRASTAR_APP_NAME;
  else process.env.ULTRASTAR_APP_NAME = previous.name;
  await rm(base, { recursive: true, force: true });
});

const dataFile = (name: string): Promise<string> =>
  Effect.runPromise(resolveDataFilePath(name));

const entry = (dir: string, apiId: number, name: string): DownloadedEntry => ({
  apiId,
  artist: "Abba",
  title: name,
  dirName: `Abba_-_${name}`,
  songDir: join(dir, `Abba_-_${name}`),
  downloadedAt: "2026-01-01T00:00:00.000Z",
});

const stored = async (): Promise<DownloadedEntry[]> =>
  JSON.parse(await readFile(await dataFile("downloaded.json"), "utf8"));

const id = (path: string): string => {
  const root = state.roots.find((r) => r.path === path);
  if (!root) throw new Error(`no root ${path}`);
  return root.id;
};

const codeOf = async (run: Promise<unknown>) =>
  run.then(
    () => "resolved",
    (error) => errorCodeOf(error),
  );

/** Two roots, "first" is the download target, one song in each. */
beforeEach(async () => {
  await rm(await Effect.runPromise(getCacheDir()), {
    recursive: true,
    force: true,
  });
  await Effect.runPromise(getCacheDir());
  const stamp = crypto.randomUUID().slice(0, 8);
  first = join(base, `first-${stamp}`);
  second = join(base, `second-${stamp}`);
  await mkdir(join(first, "Abba_-_Tiger"), { recursive: true });
  await mkdir(join(second, "Abba_-_Waterloo"), { recursive: true });
  await writeFile(
    await dataFile("config.json"),
    JSON.stringify({
      downloadDir: first,
      browser: "edge",
      libraryRoots: [
        { id: "r1", path: first },
        { id: "r2", path: second },
      ],
      downloadRootId: "r1",
    }),
  );
  await writeFile(
    await dataFile("downloaded.json"),
    JSON.stringify([entry(first, 1, "Tiger"), entry(second, 2, "Waterloo")]),
  );
  state.config = await Effect.runPromise(loadConfig);
  await reloadDownloadedEntries();
});

test("listRoots: live reachability and song counts from the index", async () => {
  await rm(second, { recursive: true });
  expect(await roots.listRoots(state)).toEqual([
    { id: "r1", path: first, online: true, songCount: 1 },
    { id: "r2", path: second, online: false, songCount: 1 },
  ]);
});

test("addRootRejectsNested", async () => {
  expect(await codeOf(roots.addRoot(state, join(first, "sub")))).toBe("nested");
  expect(await codeOf(roots.addRoot(state, base))).toBe("nested");
  expect(state.roots).toHaveLength(2);
});

test("addRootRejectsDuplicate", async () => {
  expect(await codeOf(roots.addRoot(state, `${first}\\`))).toBe("duplicate");
  expect(state.roots).toHaveLength(2);
});

test("addRoot appends the folder and keeps the download target", async () => {
  const third = `${second}-third`;
  await mkdir(third);
  await roots.addRoot(state, third);
  expect(state.roots.map((r) => r.path)).toEqual([first, second, third]);
  expect(state.downloadRoot?.id).toBe("r1");
  expect(state.onlineRoots.has(id(third))).toBe(true);
});

test("addRoot without any config makes the folder the download target", async () => {
  state.config = null;
  await rm(await dataFile("config.json"));
  await roots.addRoot(state, second);
  expect(state.roots.map((r) => r.path)).toEqual([second]);
  expect(state.downloadDir).toBe(second);
  expect((state.config as { browser: string } | null)?.browser).toBe("edge");
});

test("removeLastRootIsRefused", async () => {
  await roots.removeRoot(state, "r2");
  expect(await codeOf(roots.removeRoot(state, "r1"))).toBe("lastRoot");
  expect(state.roots.map((r) => r.id)).toEqual(["r1"]);
});

test("removeRootKeepsEntriesInFile", async () => {
  await roots.removeRoot(state, "r2");
  await state.upsertDownloaded(entry(first, 3, "Fernando"));
  expect((await stored()).map((e) => e.apiId).sort()).toEqual([1, 2, 3]);
  expect(state.downloaded.map((e) => e.apiId).sort()).toEqual([1, 3]);
  expect(
    state.isDownloadedSong({ apiId: 2, artist: "Abba", title: "Waterloo" }),
  ).toBe(false);
});

test("a removed folder that is added again shows its songs again", async () => {
  await roots.removeRoot(state, "r2");
  await roots.addRoot(state, second);
  const added = id(second);
  expect(state.downloaded.map((e) => e.apiId).sort()).toEqual([1, 2]);
  expect((await stored()).find((e) => e.apiId === 2)?.rootId).toBe(added);
});

test("removing the download target moves it to the next folder", async () => {
  await roots.removeRoot(state, "r1");
  expect(state.config?.downloadDir).toBe(second);
  expect(state.config?.downloadRootId).toBe("r2");
  const { config } = normalizeLibraryConfig(state.config!);
  expect(config.libraryRoots?.map((r) => r.id)).toEqual(["r2"]);
});

test("setDownloadRoot sets id and downloadDir together", async () => {
  await roots.setDownloadRoot(state, "r2");
  expect(state.config?.downloadRootId).toBe("r2");
  expect(state.config?.downloadDir).toBe(second);
  const { config } = normalizeLibraryConfig(state.config!);
  expect(config.downloadRootId).toBe("r2");
  expect(config.libraryRoots).toHaveLength(2);
});

test("setRootPathKeepsEntriesAttached", async () => {
  const moved = `${second}-moved`;
  await mkdir(join(moved, "Abba_-_Waterloo"), { recursive: true });
  await rm(second, { recursive: true });
  await roots.setRootPath(state, "r2", moved);
  const after = (await stored()).find((e) => e.apiId === 2);
  expect(after?.rootId).toBe("r2");
  expect(after?.songDir).toBe(
    entryDir({ id: "r2", path: moved }, "Abba_-_Waterloo"),
  );
  expect(state.downloaded.find((e) => e.apiId === 2)?.offline).toBeUndefined();
});

test("setRootPath on the download target leaves no extra root", async () => {
  const moved = `${first}-moved`;
  await mkdir(moved);
  await roots.setRootPath(state, "r1", moved);
  expect(state.config?.downloadDir).toBe(moved);
  const { config, changed } = normalizeLibraryConfig(state.config!);
  expect(changed).toBe(false);
  expect(config.libraryRoots).toEqual([
    { id: "r1", path: moved },
    { id: "r2", path: second },
  ]);
});

test("setRootPath is checked against the other folders only", async () => {
  await roots.setRootPath(state, "r2", second);
  expect(await codeOf(roots.setRootPath(state, "r2", first))).toBe("duplicate");
  expect(
    await codeOf(roots.setRootPath(state, "r2", join(first, "sub"))),
  ).toBe("nested");
  expect(state.roots[1]).toEqual({ id: "r2", path: second });
});

test("validateIpc accepts a config with libraryRoots and rejects bad ones", () => {
  const config = { downloadDir: "D:/Lib", browser: "edge" };
  const save = (libraryRoots: unknown) => () =>
    validateIpcPayload("settings:save", { ...config, libraryRoots });
  expect(save([{ id: "r1", path: "D:/Lib" }])).not.toThrow();
  expect(save(undefined)).not.toThrow();
  expect(save([{}])).toThrow();
  expect(save([{ id: "r1" }])).toThrow();
  expect(save("D:/Lib")).toThrow();
});

test("validateIpc checks the root channels", () => {
  const ok = validateIpcPayload;
  expect(() => ok("library:roots", undefined)).not.toThrow();
  expect(() => ok("library:addRoot", "D:/Lib")).not.toThrow();
  expect(() => ok("library:addRoot", "")).toThrow();
  expect(() => ok("library:setRootPath", { id: "r1", path: "D:/L" })).not.toThrow();
  expect(() => ok("library:setRootPath", { id: "r1", path: "" })).toThrow();
  expect(() => ok("library:setDownloadRoot", "r1")).not.toThrow();
  expect(() => ok("library:setDownloadRoot", 1)).toThrow();
  expect(() => ok("library:removeRoot", "r1")).not.toThrow();
  expect(() => ok("library:removeRoot", undefined)).toThrow();
});

test("adding a folder does not rewrite downloaded.json without need", async () => {
  // The migration's one-time backup must still find the file as it was.
  const path = await dataFile("downloaded.json");
  const before = `${JSON.stringify([entry(first, 1, "Tiger")], null, 2)}\n`;
  await writeFile(
    path,
    before.replace('"songDir"', '"rootId": "r1", "relDir": "x", "songDir"'),
  );
  const bytes = await readFile(path, "utf8");
  const third = `${second}-third`;
  await mkdir(third);
  await roots.addRoot(state, third);
  expect(await readFile(path, "utf8")).toBe(bytes);
});

const choose = async (dir: string): Promise<void> => {
  picked = dir;
  await handlers["settings:chooseDirectory"]();
  picked = null;
};

test("addRoot and setRootPath reject a path no dialog returned", async () => {
  const outside = `${second}-outside`;
  await mkdir(outside);
  expect(await codeOf(handlers["library:addRoot"](outside))).toBe("notChosen");
  expect(
    await codeOf(handlers["library:setRootPath"]({ id: "r2", path: outside })),
  ).toBe("notChosen");
  expect(state.roots.map((r) => r.path)).toEqual([first, second]);
});

test("a path from the dialog is accepted, once", async () => {
  const third = `${second}-third`;
  await mkdir(third);
  await choose(third);
  await handlers["library:addRoot"](third);
  expect(state.roots.map((r) => r.path)).toEqual([first, second, third]);
  await handlers["library:removeRoot"](id(third));
  expect(await codeOf(handlers["library:addRoot"](third))).toBe("notChosen");

  await choose(third);
  await handlers["library:setRootPath"]({ id: "r2", path: third });
  expect(state.roots[1]?.path).toBe(third);
});

test("the dialog's own path is stored, not the renderer's spelling", async () => {
  const third = `${second}-third`;
  await mkdir(join(third, "sub"), { recursive: true });
  const spelled = `${third}${sep}sub${sep}..`;
  await choose(third);
  await handlers["library:addRoot"](spelled);
  expect(state.roots[2]?.path).toBe(third);

  await handlers["library:removeRoot"](id(third));
  await choose(third);
  await handlers["library:setRootPath"]({ id: "r2", path: spelled });
  expect(state.roots[1]?.path).toBe(third);
});

test("opening the dialog again drops the earlier pick", async () => {
  const third = `${second}-third`;
  const fourth = `${second}-fourth`;
  await mkdir(third);
  await mkdir(fourth);
  await choose(third);
  await choose(fourth);
  expect(await codeOf(handlers["library:addRoot"](third))).toBe("notChosen");
});

test("settings:save cannot change the library fields", async () => {
  await handlers["settings:save"]({
    downloadDir: "C:\\",
    browser: "chrome",
    libraryRoots: [{ id: "evil", path: "C:\\" }],
    downloadRootId: "evil",
  });
  expect(state.config?.browser).toBe("chrome");
  expect(state.config?.downloadDir).toBe(first);
  expect(state.config?.downloadRootId).toBe("r1");
  expect(state.roots.map((r) => r.path)).toEqual([first, second]);
});
