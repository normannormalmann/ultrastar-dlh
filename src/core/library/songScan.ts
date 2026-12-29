import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { decodeSongBytes } from "../edit/songFile.ts";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
import { safeSongFile } from "./inspect.ts";
import { isTrashDir } from "./trash.ts";

export type ScannedSong = {
  file: string;
  songDir: string;
  artist: string;
  title: string;
  audioPath: string;
};
export type ScanSkip = {
  file: string;
  reason: "noAudioHeader" | "audioMissing";
};
/**
 * Listing walks the folders first (the total is not known yet), reading then
 * opens every txt found. Large libraries take minutes for both.
 */
export type ScanProgress =
  | { phase: "listing"; folders: number }
  | { phase: "reading"; done: number; total: number };

/**
 * Like scanSongFiles (no directory symlinks), but takes every *.txt. Roots
 * are listed one after the other, each sorted; the folder count runs on.
 */
const listTxtFiles = async (
  roots: readonly string[],
  onFolder?: (folders: number) => void,
): Promise<string[]> => {
  const all: string[] = [];
  let files: string[] = [];
  let folders = 0;
  const visit = async (dir: string): Promise<void> => {
    let entries: import("node:fs").Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    onFolder?.(++folders);
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!isTrashDir(entry.name)) await visit(path);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".txt"))
        files.push(path);
    }
  };
  for (const root of roots) {
    files = [];
    await visit(root);
    all.push(...files.sort());
  }
  return all;
};

/**
 * Finds every UltraStar song below the root(s), whatever the txt is called.
 * Files that are not songs (no parse, no title/artist) are ignored silently.
 */
export const scanUltraStarSongs = (
  root: string | readonly string[],
  onProgress?: (progress: ScanProgress) => void,
): Effect.Effect<{ songs: ScannedSong[]; skipped: ScanSkip[] }, never> =>
  Effect.promise(async () => {
    const songs: ScannedSong[] = [];
    const skipped: ScanSkip[] = [];
    const files = await listTxtFiles(
      typeof root === "string" ? [root] : root,
      (folders) => onProgress?.({ phase: "listing", folders }),
    );
    let done = 0;
    for (const file of files) {
      onProgress?.({ phase: "reading", done: done++, total: files.length });
      let song: ReturnType<typeof parseSongTxt>;
      try {
        song = parseSongTxt(decodeSongBytes(await readFile(file)).text);
      } catch {
        continue;
      }
      const artist = headerValue(song, "ARTIST")?.trim() ?? "";
      const title = headerValue(song, "TITLE")?.trim() ?? "";
      if (!artist || !title) continue;
      // A blank #AUDIO counts as absent, so foreign txts fall back to #MP3.
      const audio =
        headerValue(song, "AUDIO")?.trim() ||
        headerValue(song, "MP3")?.trim() ||
        "";
      if (!audio) {
        skipped.push({ file, reason: "noAudioHeader" });
        continue;
      }
      const songDir = resolve(file, "..");
      const audioPath = await safeSongFile(songDir, audio);
      if (!audioPath) {
        skipped.push({ file, reason: "audioMissing" });
        continue;
      }
      songs.push({ file, songDir, artist, title, audioPath });
    }
    onProgress?.({ phase: "reading", done, total: files.length });
    return { songs, skipped };
  });
