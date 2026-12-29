import { atomicWrite } from "../storage/atomicFile.ts";
// src/core/edit/songFile.ts
// Disk side of the editor: read a song file for editing, write it back.
// Two promises are kept here. A file someone changed meanwhile (a repair, a
// genre patch, another editor) is never overwritten blindly, and the version
// from before the first editor save survives as <name>.bak.
// Also home of resolveSongFile: a folder's song file may have any name.
import { createHash, randomUUID } from "node:crypto";
import {
  access,
  copyFile,
  open,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join, relative, resolve } from "node:path";
import { Effect } from "effect";
import {
  headerValue,
  parseSongTxt,
  SongTxtError,
  type SongTxtErrorCode,
  serializeSongTxt,
  type SongTxt,
  withTrack,
} from "./songTxt.ts";
import {
  applySyncHints,
  collectSyncHints,
  parseSyncHints,
  SYNC_HINTS_FILE,
  serializeSyncHints,
} from "./syncHints.ts";

/** The name new downloads write, and the one that always wins. */
export const SONG_FILE = "song.txt";
export const BACKUP_FILE = "song.txt.bak";

export type SongFileErrorCode =
  | SongTxtErrorCode
  | "notFound"
  /** Several song files and none of them song.txt (resolveSongFile). */
  | "ambiguous"
  | "changedOnDisk"
  | "writeFailed";

export type SongFileError = { code: SongFileErrorCode; line?: number };

export type LoadedSong = {
  song: SongTxt;
  /** Hash of the bytes read - the save checks the file still has it. */
  revision: string;
  /** Absolute path of the audio named in #MP3/#AUDIO, if it exists inside the folder. */
  audioPath: string | null;
  /** The file was not UTF-8; saving will convert it. */
  converted: boolean;
};

const vorhanden = (p: string): Promise<boolean> =>
  access(p).then(
    () => true,
    () => false,
  );

const hash = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");

/**
 * USDB files from before the UTF-8 era are Windows-1252. A fatal UTF-8
 * decode tells the two apart; the rare mojibake file that happens to be
 * valid UTF-8 is read as what it claims to be.
 */
export const decodeSongBytes = (
  bytes: Uint8Array,
): { text: string; bom: boolean; converted: boolean } => {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  const rumpf = bom ? bytes.subarray(3) : bytes;
  try {
    return {
      text: new TextDecoder("utf-8", { fatal: true }).decode(rumpf),
      bom,
      converted: false,
    };
  } catch {
    return {
      text: new TextDecoder("windows-1252").decode(rumpf),
      bom: false,
      converted: true,
    };
  }
};

const BOM_BYTES = [0xef, 0xbb, 0xbf] as const;

const startsWithBom = (bytes: Uint8Array): boolean =>
  BOM_BYTES.every((byte, index) => bytes[index] === byte);

/** Character to byte for Windows-1252, the reverse of its decoder. */
let cp1252: Map<string, number> | null = null;

/** null when a character has no Windows-1252 byte. */
const encodeCp1252 = (text: string): Uint8Array | null => {
  if (!cp1252) {
    const decoder = new TextDecoder("windows-1252");
    cp1252 = new Map();
    for (let byte = 0; byte < 256; byte++)
      cp1252.set(decoder.decode(new Uint8Array([byte])), byte);
  }
  const chars = [...text];
  const bytes = new Uint8Array(chars.length);
  for (const [index, char] of chars.entries()) {
    const byte = cp1252.get(char);
    if (byte === undefined) return null;
    bytes[index] = byte;
  }
  return bytes;
};

const ENCODING_LINE = /^\uFEFF?#\s*ENCODING\s*:([^\r\n]*)/i;
const claimsUtf8 = (value: string): boolean => /^\s*utf-?8\s*$/i.test(value);
const claimsCp1252 = (value: string): boolean =>
  /^\s*(cp-?1252|windows-?1252|latin-?1|iso-?8859-?1)\s*$/i.test(value);

/** Lines with their line ending; the header block ends at the first other non-empty line. */
const headerBlockEnd = (lines: string[]): number => {
  let last = -1;
  for (const [index, line] of lines.entries()) {
    const bare = line.replace(/^\uFEFF/, "");
    if (bare.startsWith("#")) last = index;
    else if (bare.trim() !== "") break;
  }
  return last;
};

/**
 * `text` without the #ENCODING lines `drop` rejects; with `#ENCODING:<add>`
 * after the last header when `add` is given and no #ENCODING line is left.
 */
const withEncodingLines = (
  text: string,
  drop: (value: string) => boolean,
  add?: string,
): string => {
  const lines = text
    .split(/(?<=\n)/)
    .filter((line) => {
      const m = ENCODING_LINE.exec(line);
      return !m || !drop(m[1] as string);
    });
  if (add !== undefined && !lines.some((line) => ENCODING_LINE.test(line))) {
    const at = headerBlockEnd(lines);
    const before = lines[at] ?? "";
    const eol = /\r?\n$/.exec(before)?.[0] ?? (text.includes("\r\n") ? "\r\n" : "\n");
    if (at >= 0 && !/\n$/.test(before)) lines[at] = before + eol;
    lines.splice(at + 1, 0, `#ENCODING:${add}${eol}`);
  }
  return lines.join("");
};

/**
 * `text` as bytes for a file that was `like` before, so a rewrite never
 * changes the file's encoding behind the user's back:
 * - Windows-1252 stays Windows-1252 (also an ASCII file that claims it in
 *   #ENCODING); a CP1252 claim the old file had is kept or put back, a
 *   UTF-8 claim goes. A character Windows-1252 cannot hold makes it UTF-8
 *   with BOM, without the now wrong claim.
 * - UTF-8 keeps its BOM or its lack of one; a non-UTF-8 claim goes.
 * - `utf8` (the editor's policy): always UTF-8, a converted file gets a BOM.
 * A BOM in front of a Windows-1252 body is kept.
 */
export const encodeSongText = (
  text: string,
  like: Uint8Array,
  options: { utf8?: boolean } = {},
): Uint8Array => {
  const old = decodeSongBytes(like);
  const hadBom = startsWithBom(like);
  const body = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const oldClaim = old.text
    .split(/\r?\n/)
    .map((line) => ENCODING_LINE.exec(line)?.[1])
    .find((value) => value !== undefined);
  const asciiOnly = like.every((byte) => byte < 0x80);
  const cpLike =
    old.converted || (oldClaim !== undefined && claimsCp1252(oldClaim) && asciiOnly);
  if (cpLike && !options.utf8) {
    const restore =
      oldClaim !== undefined && !claimsUtf8(oldClaim) ? oldClaim.trim() : undefined;
    const bytes = encodeCp1252(withEncodingLines(body, claimsUtf8, restore));
    if (bytes) return hadBom ? new Uint8Array([...BOM_BYTES, ...bytes]) : bytes;
  }
  const utf8 = new TextEncoder().encode(
    withEncodingLines(body, (value) => !claimsUtf8(value)),
  );
  // Converted from Windows-1252: without a BOM, games that guess the
  // encoding may keep reading it as Windows-1252.
  return hadBom || old.converted || (cpLike && !options.utf8)
    ? new Uint8Array([...BOM_BYTES, ...utf8])
    : utf8;
};

/** Which text file of a folder is its song (resolveSongFile). */
export type SongFileResolution =
  | { kind: "found"; name: string }
  | { kind: "ambiguous"; names: string[] }
  | { kind: "none" };

/** Bytes read from a candidate .txt: enough for any real header block. */
const HEAD_BYTES = 16 * 1024;

const isSongTxtName = (name: string): boolean =>
  name.toLowerCase() === SONG_FILE;

/**
 * True if the start of a file looks like an UltraStar song: #TITLE and
 * #ARTIST in the header block and at least one note line after it. The
 * encoding is told apart as in decodeSongBytes; a multi-byte character cut
 * off at the end of the head is not an error.
 */
export const looksLikeSongHead = (head: Uint8Array): boolean => {
  const bom = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf;
  const body = bom ? head.subarray(3) : head;
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(body, {
      stream: true,
    });
  } catch {
    text = new TextDecoder("windows-1252").decode(body);
  }
  let title = false;
  let artist = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === "") continue;
    if (line.startsWith("#")) {
      const colon = line.indexOf(":");
      const key = line.slice(1, colon < 0 ? undefined : colon).trim().toUpperCase();
      if (key === "TITLE") title = true;
      else if (key === "ARTIST") artist = true;
      continue;
    }
    if (/^[:*FRG]\s*-?\d+\s+\d+\s+-?\d+/.test(line)) return title && artist;
  }
  return false;
};

const readHead = async (path: string): Promise<Uint8Array | null> => {
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    handle = await open(path, "r");
    const buffer = new Uint8Array(HEAD_BYTES);
    const { bytesRead } = await handle.read(buffer, 0, HEAD_BYTES, 0);
    return buffer.subarray(0, bytesRead);
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
};

/**
 * The song file among the given entries of `dir` (plain files only, as
 * readdir lists them). song.txt, in any case, always wins without reading
 * anything. Otherwise every *.txt with a valid UltraStar head counts: one
 * is the song, several are ambiguous, none means no song. Backups and work
 * files (*.bak, *.old, *.tmp, *.trashed) never end in .txt, so they never
 * count.
 */
export const resolveSongFileIn = async (
  dir: string,
  names: readonly string[],
): Promise<SongFileResolution> => {
  const songTxt = names.find(isSongTxtName);
  if (songTxt !== undefined) return { kind: "found", name: songTxt };
  const valid: string[] = [];
  for (const name of [...names].sort()) {
    if (!name.toLowerCase().endsWith(".txt")) continue;
    const head = await readHead(join(dir, name));
    if (head && looksLikeSongHead(head)) valid.push(name);
  }
  const [only] = valid;
  if (only === undefined) return { kind: "none" };
  return valid.length === 1
    ? { kind: "found", name: only }
    : { kind: "ambiguous", names: valid };
};

/**
 * Which file of a song folder is the song, whatever it is called (issue
 * #56): see resolveSongFileIn. The name is returned exactly as it is on
 * disk. Links are never taken (safeSongFile guards the reads anyway). An
 * unreadable folder has no song.
 */
export const resolveSongFile = async (
  dir: string,
): Promise<SongFileResolution> => {
  // Always listed, never assumed: on a case-insensitive file system
  // "song.txt" would also open "SONG.TXT", and writing under the assumed
  // spelling would rename the user's file.
  let names: string[];
  try {
    names = (await readdir(dir, { withFileTypes: true }))
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name);
  } catch {
    return { kind: "none" };
  }
  return resolveSongFileIn(dir, names);
};

/** The resolved name, or null when the folder has no (unambiguous) song. */
export const songFileName = async (dir: string): Promise<string | null> => {
  const found = await resolveSongFile(dir);
  return found.kind === "found" ? found.name : null;
};

/** The editor's backup of a song file: "<name>.bak". */
export const backupFileOf = (name: string): string => `${name}.bak`;

/**
 * The header value comes from a downloaded file: "#MP3:..\..\x" must not
 * point the media protocol anywhere outside the song folder.
 */
export const mediaInside = (
  songDir: string,
  name: string | undefined,
): string | null => {
  const sauber = name?.trim();
  if (!sauber) return null;
  const ziel = resolve(songDir, sauber);
  const rel = relative(resolve(songDir), ziel);
  if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return null;
  return ziel;
};

/**
 * Only created songs have hints, and those are solo: a duet would leave no
 * way to tell which track a range belongs to. Never fails - without the
 * file the song simply has no markers.
 */
const mitHinweisen = async (
  songDir: string,
  song: SongTxt,
): Promise<SongTxt> => {
  const spur = song.tracks[0];
  if (song.tracks.length !== 1 || !spur) return song;
  try {
    const roh = await readFile(join(songDir, SYNC_HINTS_FILE), "utf8");
    return withTrack(
      song,
      0,
      applySyncHints(spur, parseSyncHints(JSON.parse(roh))),
    );
  } catch {
    return song;
  }
};

/**
 * The hints as they stand after editing. Nothing left - everything checked -
 * removes the file, so the folder is as clean as a downloaded song's.
 */
const schreibeHinweise = async (
  songDir: string,
  song: SongTxt,
): Promise<void> => {
  const pfad = join(songDir, SYNC_HINTS_FILE);
  const spur = song.tracks[0];
  const hints = song.tracks.length === 1 && spur ? collectSyncHints(spur) : [];
  if (hints.length > 0) {
    await atomicWrite(pfad, serializeSyncHints(hints));
  } else if (await vorhanden(pfad)) {
    await rm(pfad, { force: true });
  }
};

const alsFehler = (e: unknown): SongFileError =>
  e instanceof SongTxtError
    ? { code: e.code, ...(e.line !== undefined ? { line: e.line } : {}) }
    : { code: "badValue" };

/** `name` is the folder's song file as resolveSongFile found it. */
export const loadSongForEdit = (
  songDir: string,
  exists: (p: string) => boolean,
  name: string = SONG_FILE,
): Effect.Effect<LoadedSong, SongFileError> =>
  Effect.gen(function* () {
    const bytes = yield* Effect.tryPromise({
      try: () => readFile(join(songDir, name)),
      catch: (): SongFileError => ({ code: "notFound" }),
    });
    const { text, converted } = decodeSongBytes(bytes);
    const roh = yield* Effect.try({
      try: () => parseSongTxt(text),
      catch: alsFehler,
    });
    const song = yield* Effect.promise(() => mitHinweisen(songDir, roh));
    // #AUDIO replaces #MP3 in format 1.1; older files only know #MP3.
    const kandidat = mediaInside(
      songDir,
      headerValue(song, "AUDIO") ?? headerValue(song, "MP3"),
    );
    return {
      song,
      revision: hash(bytes),
      audioPath: kandidat !== null && exists(kandidat) ? kandidat : null,
      converted,
    };
  });

/** Writes back under the same `name`; the first save keeps `<name>.bak`. */
export const saveEditedSong = (
  songDir: string,
  song: SongTxt,
  revision: string,
  name: string = SONG_FILE,
): Effect.Effect<{ revision: string }, SongFileError> =>
  Effect.gen(function* () {
    const pfad = join(songDir, name);
    const aktuell = yield* Effect.tryPromise({
      try: () => readFile(pfad),
      catch: (): SongFileError => ({ code: "notFound" }),
    });
    if (hash(aktuell) !== revision) {
      return yield* Effect.fail<SongFileError>({ code: "changedOnDisk" });
    }
    // Inside the try: song comes over IPC and may not even have headers.
    const text = yield* Effect.try({
      try: () => serializeSongTxt(song),
      catch: alsFehler,
    });
    // Always written as UTF-8 (encodeSongText's utf8 policy): any other
    // #ENCODING goes, so the game does not decode it wrongly - also on a
    // second save, or for an ASCII-only file that claimed CP1252 and now gets
    // its first umlaut. A converted file gets a BOM.
    const neu = encodeSongText(text, aktuell, { utf8: true });
    const tmp = `${pfad}.${randomUUID()}.tmp`;
    yield* Effect.tryPromise({
      try: async () => {
        // Only the first save backs up. Overwriting it each time would leave
        // nothing but the previous save of this session - the hand-made
        // original the user may want back would be gone after two saves.
        const backup = join(songDir, backupFileOf(name));
        if (!(await vorhanden(backup))) await copyFile(pfad, backup);
        try {
          await writeFile(tmp, neu);
          await rename(tmp, pfad);
        } catch (e) {
          // A game holding the file open makes the rename fail on Windows.
          await rm(tmp, { force: true });
          throw e;
        }
      },
      catch: (): SongFileError => ({ code: "writeFailed" }),
    });
    // After the song file, and never failing the save: the song is what counts,
    // a lost marker file only costs the markers.
    yield* Effect.promise(() =>
      schreibeHinweise(songDir, song).catch(() => {}),
    );
    return { revision: hash(neu) };
  });
