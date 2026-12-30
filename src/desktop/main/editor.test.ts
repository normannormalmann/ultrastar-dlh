// src/desktop/main/editor.test.ts
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { realpathSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fixOverlapsInLibrary,
  insideLibrary,
  loadForEditor,
  realSongDir,
  saveFromEditor,
} from "./editor.ts";

let wurzel: string;
let bibliothek: string;
let zweite: string;
let draussen: string;

beforeAll(async () => {
  wurzel = await mkdtemp(join(tmpdir(), "editor-ipc-"));
  bibliothek = join(wurzel, "lib");
  draussen = join(wurzel, "draussen");
  zweite = join(wurzel, "lib2");
  await mkdir(join(zweite, "Lied"), { recursive: true });
  await mkdir(join(bibliothek, "Song"), { recursive: true });
  await mkdir(draussen, { recursive: true });
  await writeFile(join(bibliothek, "Song", "song.txt"), "#BPM:300\n: 0 4 5 a\nE\n");
  await writeFile(join(draussen, "song.txt"), "#BPM:300\n: 0 4 5 geheim\nE\n");
  // A junction needs no admin rights on Windows, unlike a symlink.
  await symlink(draussen, join(bibliothek, "Abzweig"), "junction");
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true });
});

describe("insideLibrary", () => {
  it("laesst nur Unterordner der Bibliothek zu", () => {
    expect(insideLibrary(bibliothek, join(bibliothek, "Song"))).toBe(true);
    expect(insideLibrary(bibliothek, join(bibliothek, "...And You Will Know Us"))).toBe(true);
    expect(insideLibrary(bibliothek, bibliothek)).toBe(false);
    expect(insideLibrary(bibliothek, join(bibliothek, "..", "draussen"))).toBe(false);
    expect(insideLibrary(bibliothek, draussen)).toBe(false);
    expect(insideLibrary(bibliothek, 42)).toBe(false);
    expect(insideLibrary("", join(bibliothek, "Song"))).toBe(false);
  });
});

describe("realSongDir", () => {
  it("folgt keiner Verzweigung aus der Bibliothek hinaus", async () => {
    expect(await realSongDir([bibliothek], join(bibliothek, "Abzweig"))).toBeNull();
    expect(await realSongDir([bibliothek], join(bibliothek, "Song"))).not.toBeNull();
    expect(await realSongDir([bibliothek], join(bibliothek, "fehlt"))).toBeNull();
  });

  it("akzeptiert Ordner unter jedem Bibliotheksordner", async () => {
    const both = [bibliothek, zweite];
    expect(await realSongDir(both, join(bibliothek, "Song"))).not.toBeNull();
    expect(await realSongDir(both, join(zweite, "Lied"))).not.toBeNull();
    expect(await realSongDir(both, draussen)).toBeNull();
    expect(await realSongDir(both, zweite)).toBeNull();
    expect(await realSongDir(both, join(zweite, "..", "draussen"))).toBeNull();
    expect(await realSongDir([], join(bibliothek, "Song"))).toBeNull();
    // Only the listed roots count: an offline root is left out by the caller.
    expect(await realSongDir([bibliothek], join(zweite, "Lied"))).toBeNull();
  });

  it("lehnt eine Junction im zweiten Ordner ab, die hinauszeigt", async () => {
    const link = join(zweite, "Ausgang");
    try {
      await symlink(draussen, link, "junction");
    } catch {
      return; // no junctions on this system: nothing to check
    }
    expect(await realSongDir([bibliothek, zweite], link)).toBeNull();
  });
});

describe("loadForEditor / saveFromEditor", () => {
  it("laedt einen Song aus der Bibliothek", async () => {
    const r = await loadForEditor([bibliothek], join(bibliothek, "Song"));
    expect(r.ok).toBe(true);
  });

  it("verweigert Ordner hinter einer Verzweigung", async () => {
    const r = await loadForEditor([bibliothek], join(bibliothek, "Abzweig"));
    expect(r).toEqual({ ok: false, error: { code: "outsideLibrary" } });
  });

  it("verweigert unsinnige Speicher-Anfragen ohne Ausnahme", async () => {
    const r = await saveFromEditor([bibliothek], {
      songDir: join(bibliothek, "Song"),
      song: { headers: "x", notes: null, eol: "\n" } as never,
      revision: "egal",
    });
    expect(r.ok).toBe(false);
    const ohne = await saveFromEditor([bibliothek], undefined as never);
    expect(ohne).toEqual({ ok: false, error: { code: "outsideLibrary" } });
  });
});

describe("fixOverlapsInLibrary", () => {
  it("kuerzt einfache Ueberlappungen nur in Bibliotheksordnern", async () => {
    const dir = join(bibliothek, "Ueberlappt");
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, "song.txt"), "#BPM:300\n: 0 8 5 a\n: 4 2 5 b\nE\n");
    await writeFile(join(draussen, "song.txt"), "#BPM:300\n: 0 8 5 a\n: 4 2 5 b\nE\n");
    const r = await fixOverlapsInLibrary([bibliothek], [
      dir,
      join(bibliothek, "Song"),
      join(bibliothek, "Abzweig"),
      join(bibliothek, "fehlt"),
      42,
    ]);
    expect(r).toEqual({ songs: 1, notes: 1, failed: 3, fixed: [dir] });
    expect(await readFile(join(dir, "song.txt"), "utf8")).toContain(": 0 4 5 a");
    expect(await readFile(join(draussen, "song.txt"), "utf8")).toContain(": 0 8 5 a");
    expect(await fixOverlapsInLibrary([bibliothek], "kein Array")).toEqual({
      songs: 0,
      notes: 0,
      failed: 0,
      fixed: [],
    });
  });
});

describe("open editor folders", () => {
  it("records a folder on open and releases it on close", async () => {
    const { markEditorOpen, markEditorClosed, isEditorOpen, clearEditorOpen } =
      await import("./editor.ts");
    await clearEditorOpen();
    const song = join(bibliothek, "Song");
    expect(isEditorOpen(song)).toBe(false);
    await markEditorOpen([bibliothek], song);
    expect(isEditorOpen(song)).toBe(true);
    // Compared on resolved paths: another spelling of the same folder.
    expect(isEditorOpen(join(bibliothek, ".", "Song"))).toBe(true);
    await markEditorClosed([bibliothek], song);
    expect(isEditorOpen(song)).toBe(false);
  });

  it("names the real folder behind a junction", async () => {
    const { markEditorOpen, isEditorOpen, clearEditorOpen } = await import(
      "./editor.ts"
    );
    await clearEditorOpen();
    await markEditorOpen([wurzel], join(bibliothek, "Abzweig"));
    // Recorded as the real folder (the temp dir may be an 8.3 short name).
    expect(isEditorOpen(realpathSync.native(draussen))).toBe(true);
    expect(isEditorOpen(join(bibliothek, "Abzweig"))).toBe(true);
    await clearEditorOpen();
  });

  it("ignores folders outside the library", async () => {
    const { markEditorOpen, isEditorOpen, clearEditorOpen } = await import(
      "./editor.ts"
    );
    await clearEditorOpen();
    await markEditorOpen([bibliothek], draussen);
    expect(isEditorOpen(draussen)).toBe(false);
  });

  it("a clear also drops an open that was still on its way", async () => {
    const { markEditorOpen, isEditorOpen, clearEditorOpen } = await import(
      "./editor.ts"
    );
    const song = join(bibliothek, "Song");
    const late = markEditorOpen([bibliothek], song);
    await clearEditorOpen();
    await late;
    expect(isEditorOpen(song)).toBe(false);
  });

  it("keeps the order of open and close", async () => {
    const { markEditorOpen, markEditorClosed, isEditorOpen, clearEditorOpen } =
      await import("./editor.ts");
    await clearEditorOpen();
    const song = join(bibliothek, "Song");
    const opened = markEditorOpen([bibliothek], song);
    const closed = markEditorClosed([bibliothek], song);
    await Promise.all([opened, closed]);
    expect(isEditorOpen(song)).toBe(false);
  });
});

describe("Songdatei mit beliebigem Namen (#56)", () => {
  const TXT = "#TITLE:Lied\n#ARTIST:Wer\n#BPM:300\n: 0 4 5 a\n: 2 4 6 b\nE\n";

  it("laedt und speichert sie unter ihrem Namen, Sicherung <name>.bak", async () => {
    const ordner = join(bibliothek, "Benannt");
    await mkdir(ordner, { recursive: true });
    await writeFile(join(ordner, "Wer - Lied.txt"), TXT);
    const geladen = await loadForEditor([bibliothek], ordner);
    if (!geladen.ok) throw new Error(geladen.error.code);
    const gespeichert = await saveFromEditor([bibliothek], {
      songDir: ordner,
      song: geladen.song,
      revision: geladen.revision,
    });
    expect(gespeichert.ok).toBe(true);
    expect(await readFile(join(ordner, "Wer - Lied.txt.bak"), "utf8")).toBe(TXT);
    // The overlap fix goes through the same file.
    const fix = await fixOverlapsInLibrary([bibliothek], [ordner]);
    expect(fix).toMatchObject({ songs: 1, notes: 1, failed: 0 });
    expect(await readFile(join(ordner, "Wer - Lied.txt"), "utf8")).toContain(": 0 2 5 a");
  });

  it("mehrere Songdateien oeffnet der Editor nicht", async () => {
    const ordner = join(bibliothek, "Doppelt");
    await mkdir(ordner, { recursive: true });
    await writeFile(join(ordner, "Eins.txt"), TXT);
    await writeFile(join(ordner, "Zwei.txt"), TXT);
    expect(await loadForEditor([bibliothek], ordner)).toEqual({
      ok: false,
      error: { code: "ambiguous" },
    });
  });
});
