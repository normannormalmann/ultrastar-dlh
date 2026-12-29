// src/core/library/videoGapFix.ts
// The library repair for songs downloaded before the video offset was folded
// in on download: song.txt gets the offset in its timeline (videoGapShift.ts)
// and the old text goes to the app trash, so the change can be taken back
// from there. usdbSource.json stays as it is: it holds the USDB text, which
// the update run compares without the shift.

import { readFile, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { codedError, codedMessage } from "../codedError.ts";
import { decodeSongBytes } from "../edit/songFile.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { safeSongFile } from "./inspect.ts";
import { moveToTrash, type TrashFs } from "./trash.ts";
import { applyVideoGapShift, pendingVideoGap } from "./videoGapShift.ts";

const SONG_FILE = "song.txt";
const BOM = new Uint8Array([0xef, 0xbb, 0xbf]);

export type VideoGapFixRequest = {
  /** Real path of the library root the folder lies in. */
  root: string;
  /** Real path of the song folder, strictly inside the root. */
  songDir: string;
  now?: () => Date;
  trashFs?: TrashFs;
};

/** Character to byte for Windows-1252, the reverse of its decoder. */
let cp1252: Map<string, number> | null = null;
const encodeCp1252 = (text: string): Uint8Array => {
  if (!cp1252) {
    const decoder = new TextDecoder("windows-1252");
    cp1252 = new Map();
    for (let byte = 0; byte < 256; byte++)
      cp1252.set(decoder.decode(new Uint8Array([byte])), byte);
  }
  const bytes = new Uint8Array(text.length);
  for (const [index, char] of [...text].entries()) {
    const byte = cp1252.get(char);
    // Only digits and header names change, so this cannot happen; refuse
    // rather than write a different file.
    if (byte === undefined) throw codedError("usdbShiftUnsupported");
    bytes[index] = byte;
  }
  return bytes;
};

/** The new text in the encoding the old file had (BOM, Windows-1252). */
const encodeLike = (
  decoded: ReturnType<typeof decodeSongBytes>,
  text: string,
): Uint8Array => {
  if (decoded.converted) return encodeCp1252(text);
  const body = new TextEncoder().encode(text);
  if (!decoded.bom) return body;
  const bytes = new Uint8Array(BOM.length + body.length);
  bytes.set(BOM);
  bytes.set(body, BOM.length);
  return bytes;
};

const header = (text: string, name: string): string =>
  new RegExp(`^\\uFEFF?#${name}:([^\\r\\n]*)`, "im").exec(text)?.[1]?.trim() ??
  "";

/**
 * Folds the pending video offset of one song into its timeline. Returns
 * "unchanged" when nothing is pending. Throws `usdbSongUnavailable` when
 * song.txt is missing or a link out of the folder, the coded errors of
 * applyVideoGapShift when the offset cannot be folded in, and `fileLocked`
 * or the file system's error when a write or the trash fails; in each of
 * these cases song.txt is as before.
 */
export const fixVideoGap = (
  req: VideoGapFixRequest,
): Promise<"fixed" | "unchanged"> =>
  serializeFile(join(req.songDir, SONG_FILE), async () => {
    const { root, songDir } = req;
    const path = await safeSongFile(songDir, SONG_FILE);
    // An app-level code (desktop/shared/appErrors.ts), same message format.
    if (!path) throw new Error(codedMessage("usdbSongUnavailable"));
    const songPath = join(songDir, SONG_FILE);
    const oldBytes = await readFile(path);
    const decoded = decodeSongBytes(oldBytes);
    const seconds = pendingVideoGap(decoded.text);
    if (seconds === null) return "unchanged";
    const newBytes = encodeLike(
      decoded,
      applyVideoGapShift(decoded.text, seconds),
    );

    const ts = (req.now?.() ?? new Date()).getTime();
    const copyPath = join(songDir, `${SONG_FILE}.${ts}.old`);
    const relDir = relative(root, songDir).split(sep).join("/");
    await atomicWrite(copyPath, oldBytes);
    try {
      await atomicWrite(songPath, newBytes);
    } catch (error) {
      await rm(copyPath, { force: true });
      throw error;
    }
    try {
      await moveToTrash(
        root,
        {
          reason: "videoGapFix",
          song: {
            artist: header(decoded.text, "ARTIST"),
            title: header(decoded.text, "TITLE"),
            relDir,
          },
        },
        [{ file: copyPath, from: `${relDir}/${SONG_FILE}` }],
        req.trashFs,
      );
    } catch (error) {
      // Without the old text in the trash the change could not be taken
      // back: the song goes back to how it was.
      await atomicWrite(songPath, oldBytes);
      await rm(copyPath, { force: true });
      throw error;
    }
    return "fixed";
  });
