// src/core/edit/songFile.test.ts
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, Either } from "effect";
import { markChecked, type NotePatch, shiftFrom, updateNote } from "./noteEdits.ts";
import { SYNC_HINTS_FILE } from "./syncHints.ts";
import { type SongTxt, type Track, withTrack } from "./songTxt.ts";
import {
  backupFileOf,
  decodeSongBytes,
  encodeSongText,
  loadSongForEdit,
  looksLikeSongHead,
  mediaInside,
  openSongFile,
  resolveSongFile,
  resolveSongFileIn,
  SONG_FILE,
  saveEditedSong,
} from "./songFile.ts";

const BACKUP = backupFileOf(SONG_FILE);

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
    expect(await readFile(join(dir, BACKUP), "utf8")).toBe(TXT);
    expect((await lade()).revision).toBe(revision);
  });

  it("ueberschreibt keine Datei, die sich inzwischen geaendert hat", async () => {
    const geladen = await lade();
    await writeFile(join(dir, SONG_FILE), `${TXT}\n`, "utf8");
    const e = await Effect.runPromise(
      Effect.either(saveEditedSong(dir, geladen.song, geladen.revision)),
    );
    expect(Either.isLeft(e) && e.left).toEqual({ code: "changedOnDisk" });
    expect(existsSync(join(dir, BACKUP))).toBe(false);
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
    expect(await readFile(join(dir, BACKUP), "utf8")).toBe(TXT);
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
    // A backslash separates on every platform (song files come from Windows).
    expect(mediaInside(dir, "Medien\\audio.mp3")).toBe(join(dir, "Medien", "audio.mp3"));
    // An absolute path in this platform's spelling - on Linux "C:\..." is
    // just an odd file name inside the folder.
    const absolut = process.platform === "win32" ? "C:\\Windows\\win.ini" : "/etc/passwd";
    expect(mediaInside(dir, absolut)).toBeNull();
    expect(mediaInside(dir, "  ")).toBeNull();
    expect(mediaInside(dir, undefined)).toBeNull();
  });

  it("laesst Namen zu, die mit zwei Punkten beginnen", () => {
    expect(mediaInside(dir, "...Intro.mp3")).toBe(join(dir, "...Intro.mp3"));
    expect(mediaInside(dir, "..")).toBeNull();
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
    expect(existsSync(join(dir, BACKUP))).toBe(false);
  });
});

const canLinkFiles = await (async () => {
  const probe = await mkdtemp(join(tmpdir(), "songfile-link-"));
  try {
    await writeFile(join(probe, "t"), "x");
    await symlink(join(probe, "t"), join(probe, "l"), "file");
    return true;
  } catch {
    return false;
  } finally {
    await rm(probe, { recursive: true, force: true });
  }
})();

describe("resolveSongFile picks deterministically and takes inner links", () => {
  it("exact song.txt wins over other spellings, whatever the listing order", async () => {
    for (const names of [["Song.txt", "song.txt"], ["song.txt", "Song.txt", "SONG.TXT"]])
      expect(await resolveSongFileIn(dir, names)).toEqual({ kind: "found", name: "song.txt" });
    for (const names of [["Song.txt", "SONG.TXT"], ["SONG.TXT", "Song.txt"]])
      expect(await resolveSongFileIn(dir, names)).toEqual({ kind: "found", name: "SONG.TXT" });
  });

  it("a file named just .txt is no song file", async () => {
    await rm(join(dir, SONG_FILE));
    await writeFile(join(dir, ".txt"), TXT, "utf8");
    expect(await resolveSongFile(dir)).toEqual({ kind: "none" });
  });

  // Windows without developer mode may not create file links.
  it.skipIf(!canLinkFiles)("a linked .txt counts when its target is a file inside the folder, not outside", async () => {
    await rm(join(dir, SONG_FILE));
    await mkdir(join(dir, "data"));
    await writeFile(join(dir, "data", "song.dat"), TXT, "utf8");
    await symlink(join(dir, "data", "song.dat"), join(dir, "Abba.txt"), "file");
    expect(await resolveSongFile(dir)).toEqual({ kind: "found", name: "Abba.txt" });

    const outside = await mkdtemp(join(tmpdir(), "songfile-outside-"));
    try {
      await writeFile(join(outside, "x.txt"), TXT, "utf8");
      await rm(join(dir, "Abba.txt"));
      await symlink(join(outside, "x.txt"), join(dir, "Abba.txt"), "file");
      expect(await resolveSongFile(dir)).toEqual({ kind: "none" });
    } finally {
      await rm(outside, { recursive: true, force: true });
    }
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

describe("encodeSongText", () => {
  const cp = (s: string) => new Uint8Array(Buffer.from(s, "latin1"));
  const utf8 = (s: string) => new TextEncoder().encode(s);
  const withBom = (b: Uint8Array) => new Uint8Array([0xef, 0xbb, 0xbf, ...b]);

  it("keeps a Windows-1252 file Windows-1252, its #ENCODING included", () => {
    const old = cp("#TITLE:Gr\xfc\xdfe\n#ENCODING:CP1252\n: 0 4 5 S\xfc\nE\n");
    const text = "#TITLE:Gr\u00fc\u00dfe\n#ENCODING:CP1252\n: 0 4 5 \u00dcber\nE\n";
    expect([...encodeSongText(text, old)]).toEqual([
      ...cp("#TITLE:Gr\xfc\xdfe\n#ENCODING:CP1252\n: 0 4 5 \xdcber\nE\n"),
    ]);
  });

  it("puts a lost #ENCODING of a Windows-1252 file back", () => {
    const old = cp("#TITLE:A\r\n#ENCODING:CP1252\r\n#BPM:1\r\n: 0 4 5 \xfc\r\nE\r\n");
    const out = encodeSongText("#TITLE:A\r\n#BPM:2\r\n: 0 4 5 \u00fc\r\nE\r\n", old);
    expect(Buffer.from(out).toString("latin1")).toBe(
      "#TITLE:A\r\n#BPM:2\r\n#ENCODING:CP1252\r\n: 0 4 5 \xfc\r\nE\r\n",
    );
  });

  it("drops a UTF-8 claim when writing Windows-1252", () => {
    const old = cp("#TITLE:\xc4\n: 0 4 5 a\nE\n");
    const out = encodeSongText("#TITLE:\u00c4\n#ENCODING:UTF8\n: 0 4 5 a\nE\n", old);
    expect(Buffer.from(out).toString("latin1")).toBe("#TITLE:\xc4\n: 0 4 5 a\nE\n");
  });

  it("falls back to UTF-8 with BOM when a character has no Windows-1252 byte", () => {
    const old = cp("#TITLE:\xc4\n#ENCODING:CP1252\n: 0 4 5 a\nE\n");
    const out = encodeSongText("#TITLE:\u00c4\n#ENCODING:CP1252\n: 0 4 5 \u3042\nE\n", old);
    expect([...out.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(out.subarray(3))).toBe(
      "#TITLE:\u00c4\n: 0 4 5 \u3042\nE\n",
    );
  });

  it("keeps a BOM and keeps plain UTF-8 plain", () => {
    const text = "#TITLE:\u00c4\n: 0 4 5 a\nE\n";
    expect([...encodeSongText(text, withBom(utf8("#TITLE:x\n")))]).toEqual([
      ...withBom(utf8(text)),
    ]);
    expect([...encodeSongText(text, utf8("#TITLE:x\n"))]).toEqual([...utf8(text)]);
  });

  it("keeps an ASCII file that claims CP1252 in CP1252", () => {
    const old = utf8("#TITLE:A\n#ENCODING:CP1252\n: 0 4 5 a\nE\n");
    const out = encodeSongText("#TITLE:\u00c4\n#ENCODING:CP1252\n: 0 4 5 a\nE\n", old);
    expect(Buffer.from(out).toString("latin1")).toBe(
      "#TITLE:\xc4\n#ENCODING:CP1252\n: 0 4 5 a\nE\n",
    );
  });

  it("utf8 mode converts like the editor: BOM, no foreign #ENCODING", () => {
    const old = cp("#TITLE:\xc4\n#ENCODING:CP1252\n: 0 4 5 a\nE\n");
    const out = encodeSongText("#TITLE:\u00c4\n#ENCODING:CP1252\n: 0 4 5 a\nE\n", old, {
      utf8: true,
    });
    expect([...out]).toEqual([...withBom(utf8("#TITLE:\u00c4\n: 0 4 5 a\nE\n"))]);
  });
});

describe("openSongFile", () => {
  // The shared folder already holds a song.txt.
  let sub: string;
  beforeEach(async () => {
    sub = join(dir, "open");
    await mkdir(sub);
  });

  it("names the song file with its checked path", async () => {
    await writeFile(join(sub, "Artist - Title.txt"), TXT);
    const found = await openSongFile(sub);
    expect(found.kind).toBe("ok");
    if (found.kind === "ok") {
      expect(found.name).toBe("Artist - Title.txt");
      expect(await readFile(found.path, "utf8")).toBe(TXT);
    }
  });

  it("tells none, ambiguous and unsafe apart", async () => {
    expect(await openSongFile(sub)).toEqual({ kind: "none" });
    await writeFile(join(sub, "a.txt"), TXT);
    await writeFile(join(sub, "b.txt"), TXT);
    expect(await openSongFile(sub)).toEqual({ kind: "ambiguous" });
    // song.txt wins without reading; an empty one is not safe to use.
    await writeFile(join(sub, SONG_FILE), "");
    expect(await openSongFile(sub)).toEqual({ kind: "unsafe" });
  });
});
