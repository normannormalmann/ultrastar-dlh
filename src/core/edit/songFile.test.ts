// src/core/edit/songFile.test.ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Either } from "effect";
import { markChecked, type NotePatch, shiftFrom, updateNote } from "./noteEdits.ts";
import { SYNC_HINTS_FILE } from "./syncHints.ts";
import { type SongTxt, type Track, withTrack } from "./songTxt.ts";
import {
  BACKUP_FILE,
  decodeSongBytes,
  loadSongForEdit,
  looksLikeSongHead,
  mediaInside,
  resolveSongFile,
  SONG_FILE,
  saveEditedSong,
} from "./songFile.ts";

const TXT = "#TITLE:Lied\n#ARTIST:Wer\n#MP3:audio.mp3\n#BPM:300\n#GAP:0\n: 0 4 5 Hal\n: 4 4 7 lo\nE\n";

let dir: string;

/** The tests edit the only track; the model holds a list of them. */
const aendere = (s: SongTxt, i: number, patch: NotePatch): SongTxt =>
  withTrack(s, 0, updateNote(s.tracks[0] as Track, i, patch));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "songfile-"));
  await writeFile(join(dir, SONG_FILE), TXT, "utf8");
  await writeFile(join(dir, "audio.mp3"), "x");
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const lade = () => Effect.runPromise(loadSongForEdit(dir, existsSync));

describe("loadSongForEdit", () => {
  it("liest Song, Revision und den Audiopfad", async () => {
    const geladen = await lade();
    expect(geladen.song.tracks[0]?.notes).toHaveLength(2);
    expect(geladen.revision).toHaveLength(64);
    expect(geladen.audioPath).toBe(join(dir, "audio.mp3"));
    expect(geladen.converted).toBe(false);
  });

  it("liefert einen Code statt eines Satzes, wenn die Datei fehlt", async () => {
    await rm(join(dir, SONG_FILE));
    const e = await Effect.runPromise(Effect.either(loadSongForEdit(dir, existsSync)));
    expect(Either.isLeft(e) && e.left).toEqual({ code: "notFound" });
  });

  it("reicht Parserfehler mit Zeile durch", async () => {
    await writeFile(join(dir, SONG_FILE), "#TITLE:x\n#BPM:1\n: 0 1 1 a\nQuatsch\nE\n");
    const e = await Effect.runPromise(Effect.either(loadSongForEdit(dir, existsSync)));
    expect(Either.isLeft(e) && e.left).toEqual({ code: "badLine", line: 4 });
  });
});

describe("Hinweise auf unsichere Stellen", () => {
  const hinweise = (hints: unknown[]) =>
    writeFile(join(dir, SYNC_HINTS_FILE), JSON.stringify({ version: 1, hints }), "utf8");

  it("markiert beim Laden die Noten in den Bereichen", async () => {
    await hinweise([{ fromBeat: 4, toBeat: 8, kind: "interpolated" }]);
    const noten = (await lade()).song.tracks[0]?.notes ?? [];
    expect(noten.map((n) => n.unsure)).toEqual([undefined, "interpolated"]);
  });

  it("schreibt die Bereiche mit den neuen Beats zurueck", async () => {
    await hinweise([{ fromBeat: 4, toBeat: 8, kind: "low" }]);
    const geladen = await lade();
    const verschoben = withTrack(
      geladen.song,
      0,
      shiftFrom(geladen.song.tracks[0] as Track, 1, 2),
    );
    await Effect.runPromise(saveEditedSong(dir, verschoben, geladen.revision));
    const datei = JSON.parse(await readFile(join(dir, SYNC_HINTS_FILE), "utf8"));
    expect(datei.hints).toEqual([{ fromBeat: 6, toBeat: 10, kind: "low" }]);
    // song.txt itself carries no trace of the markers.
    expect(await readFile(join(dir, SONG_FILE), "utf8")).toContain(": 6 4 7 lo\nE\n");
  });

  it("loescht die Datei, wenn alles abgehakt ist", async () => {
    await hinweise([{ fromBeat: 4, toBeat: 8, kind: "low" }]);
    const geladen = await lade();
    const geprueft = withTrack(geladen.song, 0, markChecked(geladen.song.tracks[0] as Track, 1));
    await Effect.runPromise(saveEditedSong(dir, geprueft, geladen.revision));
    expect(existsSync(join(dir, SYNC_HINTS_FILE))).toBe(false);
  });

  it("uebersteht eine kaputte Hinweisdatei", async () => {
    await writeFile(join(dir, SYNC_HINTS_FILE), "{kaputt", "utf8");
    expect((await lade()).song.tracks[0]?.notes.some((n) => n.unsure)).toBe(false);
  });
});

describe("saveEditedSong", () => {
  it("schreibt, legt ein Backup an und liefert die neue Revision", async () => {
    const geladen = await lade();
    const neu = aendere(geladen.song, 0, { pitch: 9 });
    const { revision } = await Effect.runPromise(
      saveEditedSong(dir, neu, geladen.revision),
    );
    expect(await readFile(join(dir, SONG_FILE), "utf8")).toContain(": 0 4 9 Hal");
    expect(await readFile(join(dir, BACKUP_FILE), "utf8")).toBe(TXT);
    expect((await lade()).revision).toBe(revision);
  });

  it("ueberschreibt keine Datei, die sich inzwischen geaendert hat", async () => {
    const geladen = await lade();
    await writeFile(join(dir, SONG_FILE), `${TXT}\n`, "utf8");
    const e = await Effect.runPromise(
      Effect.either(saveEditedSong(dir, geladen.song, geladen.revision)),
    );
    expect(Either.isLeft(e) && e.left).toEqual({ code: "changedOnDisk" });
    expect(existsSync(join(dir, BACKUP_FILE))).toBe(false);
  });

  it("wandelt Windows-1252 in UTF-8 mit BOM und entfernt #ENCODING", async () => {
    const cp1252 = Buffer.from(
      "#TITLE:Gr\xfc\xdfe\n#ENCODING:CP1252\n#BPM:300\n: 0 4 5 S\xfc\nE\n",
      "latin1",
    );
    await writeFile(join(dir, SONG_FILE), cp1252);
    const geladen = await lade();
    expect(geladen.converted).toBe(true);
    expect(geladen.song.headers[0]?.value).toBe("Grüße");
    await Effect.runPromise(saveEditedSong(dir, geladen.song, geladen.revision));
    const bytes = await readFile(join(dir, SONG_FILE));
    const { text, bom } = decodeSongBytes(bytes);
    expect(bom).toBe(true);
    expect(text).toContain("#TITLE:Grüße");
    expect(text).not.toContain("#ENCODING");
  });

  it("ueberschreibt das Backup beim zweiten Speichern nicht", async () => {
    let geladen = await lade();
    await Effect.runPromise(
      saveEditedSong(dir, aendere(geladen.song, 0, { pitch: 1 }), geladen.revision),
    );
    geladen = await lade();
    await Effect.runPromise(
      saveEditedSong(dir, aendere(geladen.song, 0, { pitch: 2 }), geladen.revision),
    );
    expect(await readFile(join(dir, BACKUP_FILE), "utf8")).toBe(TXT);
  });

  it("entfernt #ENCODING:CP1252 auch bei einer reinen ASCII-Datei", async () => {
    await writeFile(join(dir, SONG_FILE), `#ENCODING:CP1252\n${TXT}`, "utf8");
    const geladen = await lade();
    expect(geladen.converted).toBe(false);
    const mitUmlaut = aendere(geladen.song, 0, { syllable: "für" });
    await Effect.runPromise(saveEditedSong(dir, mitUmlaut, geladen.revision));
    const text = await readFile(join(dir, SONG_FILE), "utf8");
    expect(text).not.toContain("#ENCODING");
    expect(text).toContain(": 0 4 5 für");
  });

  it("laesst #ENCODING:UTF8 stehen", async () => {
    await writeFile(join(dir, SONG_FILE), `#ENCODING:UTF8\n${TXT}`, "utf8");
    const geladen = await lade();
    await Effect.runPromise(saveEditedSong(dir, geladen.song, geladen.revision));
    expect(await readFile(join(dir, SONG_FILE), "utf8")).toContain("#ENCODING:UTF8");
  });

  it("behaelt ein vorhandenes BOM", async () => {
    await writeFile(join(dir, SONG_FILE), `\uFEFF${TXT}`, "utf8");
    const geladen = await lade();
    await Effect.runPromise(saveEditedSong(dir, geladen.song, geladen.revision));
    expect(decodeSongBytes(await readFile(join(dir, SONG_FILE))).bom).toBe(true);
  });
});

describe("mediaInside", () => {
  it("laesst nur Dateien im Songordner zu", () => {
    expect(mediaInside(dir, "audio.mp3")).toBe(join(dir, "audio.mp3"));
    expect(mediaInside(dir, "..\\..\\geheim.txt")).toBeNull();
    expect(mediaInside(dir, "../geheim.txt")).toBeNull();
    // An absolute path in this platform's spelling - on Linux "C:\..." is
    // just an odd file name inside the folder.
    const absolut = process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/passwd";
    expect(mediaInside(dir, absolut)).toBeNull();
    expect(mediaInside(dir, "  ")).toBeNull();
    expect(mediaInside(dir, undefined)).toBeNull();
  });
});

describe("resolveSongFile (#56)", () => {
  const NAMED = "Interpret - Titel.txt";

  it("findet eine Songdatei mit beliebigem Namen", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, NAMED), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "found", name: NAMED });
  });

  it("song.txt gewinnt gegen eine andere gueltige .txt", async () => {
    await writeFile(join(dir, NAMED), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "found", name: SONG_FILE });
  });

  it("zwei gueltige .txt ohne song.txt sind mehrdeutig", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, NAMED), TXT, "utf8");
    await writeFile(join(dir, "Duett.txt"), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({
      kind: "ambiguous",
      names: ["Duett.txt", NAMED],
    });
  });

  it("readme.txt ohne Kopf zaehlt nicht", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, "readme.txt"), "Viel Spass beim Singen!\n", "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "none" });
    await writeFile(join(dir, NAMED), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "found", name: NAMED });
  });

  it("Sicherungen und Arbeitsdateien zaehlen nie", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, `${NAMED}.bak`), TXT, "utf8");
    await writeFile(join(dir, `${NAMED}.123.old`), TXT, "utf8");
    await writeFile(join(dir, "song.txt.trashed"), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "none" });
  });

  it("ein leerer oder fehlender Ordner hat keinen Song", async () => {
    await rm(join(dir, SONG_FILE));
    expect(await resolveSongFile(dir)).toEqual({ kind: "none" });
    expect(await resolveSongFile(join(dir, "gibtsnicht"))).toEqual({ kind: "none" });
  });

  it("erkennt den Kopf in UTF-8 mit BOM und in Windows-1252", () => {
    const enc = new TextEncoder();
    expect(looksLikeSongHead(enc.encode(`\uFEFF${TXT}`))).toBe(true);
    const cp1252 = Buffer.from("#TITLE:Gr\xfc\xdfe\n#ARTIST:\xc4rzte\n#BPM:300\n: 0 4 5 x\n", "latin1");
    expect(looksLikeSongHead(cp1252)).toBe(true);
    expect(looksLikeSongHead(enc.encode("#TITLE:x\n#BPM:300\n: 0 4 5 x\n"))).toBe(false);
    expect(looksLikeSongHead(enc.encode("#TITLE:x\n#ARTIST:y\n"))).toBe(false);
    // A multi-byte character cut off at the end of the head is no reason to
    // fall back to Windows-1252.
    const cut = enc.encode(`${TXT}\u00fc`).subarray(0, -1);
    expect(looksLikeSongHead(cut)).toBe(true);
  });

  it("Editor laedt und speichert unter dem gefundenen Namen, Sicherung <name>.bak", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, NAMED), TXT, "utf8");
    const geladen = await Effect.runPromise(loadSongForEdit(dir, existsSync, NAMED));
    const neu = aendere(geladen.song, 0, { pitch: 9 });
    await Effect.runPromise(saveEditedSong(dir, neu, geladen.revision, NAMED));
    expect(await readFile(join(dir, NAMED), "utf8")).toContain(": 0 4 9 Hal");
    expect(await readFile(join(dir, `${NAMED}.bak`), "utf8")).toBe(TXT);
    expect(existsSync(join(dir, SONG_FILE))).toBe(false);
    expect(existsSync(join(dir, BACKUP_FILE))).toBe(false);
  });
});

describe("resolveSongFile keeps the name as on disk", () => {
  it("SONG.TXT stays SONG.TXT through an editor save", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, "SONG.TXT"), TXT, "utf8");
    const found = await resolveSongFile(dir);
    expect(found).toEqual({ kind: "found", name: "SONG.TXT" });
    if (found.kind !== "found") return;
    const geladen = await Effect.runPromise(loadSongForEdit(dir, existsSync, found.name));
    const neu = aendere(geladen.song, 0, { pitch: 9 });
    await Effect.runPromise(saveEditedSong(dir, neu, geladen.revision, found.name));
    const names = await readdir(dir);
    expect(names).toContain("SONG.TXT");
    expect(names).not.toContain("song.txt");
  });
});
