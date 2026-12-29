// src/core/library/videoGapFix.ts
// The library repair for songs downloaded before the video offset was folded
// in on download: the song file (any name, resolveSongFile) gets the offset
// in its timeline (videoGapShift.ts)
// and the old text goes to the app trash, so the change can be taken back
// from there (restoreVideoGapFix). usdbSource.json stays as it is: it holds the USDB text, which
// the update run compares without the shift.

import { lstat, readFile, rm } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { codedError, codedMessage } from "../codedError.ts";
import { decodeSongBytes, songFileName } from "../edit/songFile.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { safeSongFile } from "./inspect.ts";
import {
  listTrash,
  moveToTrash,
  restoreTrash,
  type TrashFs,
} from "./trash.ts";
import { applyVideoGapShift, pendingVideoGap } from "./videoGapShift.ts";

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

/**
 * `text` (decoded from `oldBytes` with decodeSongBytes) in the encoding the
 * old file had: UTF-8 or Windows-1252, with its BOM if it had one. A BOM in
 * front of a Windows-1252 body is kept too, although decodeSongBytes does not
 * report it for such a file.
 */
export const encodeSongLike = (oldBytes: Uint8Array, text: string): Uint8Array => {
  const decoded = decodeSongBytes(oldBytes);
  const body = decoded.converted
    ? encodeCp1252(text)
    : new TextEncoder().encode(text);
  const hadBom = BOM.every((byte, index) => oldBytes[index] === byte);
  if (!hadBom) return body;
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
 * the song file is missing, ambiguous or a link out of the folder, the
 * coded errors of applyVideoGapShift when the offset cannot be folded in,
 * and `fileLocked` or the file system's error when a write or the trash
 * fails; in each of these cases the song file is as before. It keeps its
 * name; the old text goes to the trash as "<name>.<ts>.old" with the
 * origin "relDir/<name>".
 */
export const fixVideoGap = async (
  req: VideoGapFixRequest,
): Promise<"fixed" | "unchanged"> => {
  const name = await songFileName(req.songDir);
  // An app-level code (desktop/shared/appErrors.ts), same message format.
  if (name === null) throw new Error(codedMessage("usdbSongUnavailable"));
  return serializeFile(join(req.songDir, name), async () => {
    const { root, songDir } = req;
    const path = await safeSongFile(songDir, name);
    if (!path) throw new Error(codedMessage("usdbSongUnavailable"));
    const songPath = join(songDir, name);
    const oldBytes = await readFile(path);
    const decoded = decodeSongBytes(oldBytes);
    const seconds = pendingVideoGap(decoded.text);
    if (seconds === null) return "unchanged";
    const newBytes = encodeSongLike(
      oldBytes,
      applyVideoGapShift(decoded.text, seconds),
    );

    const ts = (req.now?.() ?? new Date()).getTime();
    const copyPath = join(songDir, `${name}.${ts}.old`);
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
        [{ file: copyPath, from: `${relDir}/${name}` }],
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
};

/**
 * Restores a videoGapFix trash operation. Its song file always has a
 * successor (the fixed text, maybe edited since), which a plain restore
 * would never overwrite: that successor goes into the trash first, as its
 * own videoGapFix operation, so nothing is lost. If the restore is then
 * blocked or fails, the successor comes back and the old state stands.
 * `fs` is used for the restore of the chosen operation (for tests).
 */
export const restoreVideoGapFix = async (
  root: string,
  opId: string,
  fs?: TrashFs,
): Promise<{ restored: number; blocked: string[] }> => {
  const op = (await listTrash(root)).find((o) => o.id === opId);
  const [item] = op?.items ?? [];
  if (!op || op.reason !== "videoGapFix" || op.items.length !== 1 || !item)
    return restoreTrash(root, opId, fs);
  const songPath = join(root, ...item.from.split("/"));
  return serializeFile(songPath, async () => {
    const present = await lstat(songPath).then(
      (info) => info.isFile(),
      () => false,
    );
    if (!present) return restoreTrash(root, opId, fs);
    const current = await moveToTrash(root, { reason: "videoGapFix", song: op.song }, [
      songPath,
    ]);
    const putBack = () => restoreTrash(root, current.id);
    let result: { restored: number; blocked: string[] };
    try {
      result = await restoreTrash(root, opId, fs);
    } catch (error) {
      await putBack();
      throw error;
    }
    // Blocked, or the stored file was gone: the song file must not stay missing.
    if (result.blocked.length > 0 || result.restored === 0) await putBack();
    return result;
  });
};
