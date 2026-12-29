import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";

/**
 * "Name", "Name (2)", "Name (3)", ... for the leaf of relPath. Bounded: a
 * lookup that kept failing (a permission error, a corrupt library) would
 * otherwise spin the main process forever.
 */
function* candidates(
  libraryDir: string,
  relPath: string,
): Generator<{ pfad: string; dirName: string }> {
  const teile = relPath.split("/");
  const blatt = teile.pop() as string;
  const eltern = teile.join("/");
  for (let n = 1; n <= 1000; n += 1) {
    const name = n === 1 ? blatt : `${blatt} (${n})`;
    const rel = eltern ? `${eltern}/${name}` : name;
    yield { pfad: join(libraryDir, rel), dirName: name };
  }
}

const noFreeName = (relPath: string): Error =>
  new Error(`Kein freier Ordnername fuer "${relPath}" gefunden.`);

/**
 * A free folder name next to an existing one. The user chose "put it
 * beside it" over overwriting: an existing folder may hold hand-corrected
 * note work. Consequence, stated openly: the duplicate's leaf name differs,
 * so the library's done-marker will not recognise it as the same song.
 */
export const freierZielpfad = async (
  libraryDir: string,
  relPath: string,
): Promise<{ pfad: string; dirName: string }> => {
  for (const frei of candidates(libraryDir, relPath)) {
    if (!existsSync(frei.pfad)) return frei;
  }
  throw noFreeName(relPath);
};

/**
 * Like freierZielpfad, but creates the folder in the same step: mkdir without
 * "recursive" fails on an existing one, so parallel callers never share a
 * folder. The returned folder is new and belongs to the caller.
 */
export const claimFreeFolder = async (
  libraryDir: string,
  relPath: string,
): Promise<{ pfad: string; dirName: string }> => {
  await mkdir(dirname(join(libraryDir, relPath)), { recursive: true });
  for (const frei of candidates(libraryDir, relPath)) {
    try {
      await mkdir(frei.pfad);
      return frei;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
  }
  throw noFreeName(relPath);
};

/**
 * Lies in a download folder from the moment it is claimed until the download
 * is complete. A folder that still holds it was left by an interrupted run
 * (quit, crash, power loss) and may be taken over by the next download.
 */
export const INCOMPLETE_MARKER = ".download-incomplete";

/** Folders a download of this process is writing to right now. */
const inFlight = new Set<string>();
const flightKey = (path: string): string => resolve(path).toLowerCase();

/**
 * claimFreeFolder for a download: the folder gets the marker, and a folder
 * left with the marker by an interrupted download is emptied and reused
 * instead of pushing the retry to "(2)". A folder without the marker, or one
 * a download of this session is still writing, is never touched.
 * Call releaseDownloadFolder when the download ends, either way.
 */
export const claimDownloadFolder = async (
  libraryDir: string,
  relPath: string,
): Promise<{ pfad: string; dirName: string }> => {
  await mkdir(dirname(join(libraryDir, relPath)), { recursive: true });
  for (const frei of candidates(libraryDir, relPath)) {
    const key = flightKey(frei.pfad);
    try {
      await mkdir(frei.pfad);
      inFlight.add(key);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
      // Checked and taken in one synchronous step: no other claim of this
      // process can slip in between.
      if (inFlight.has(key) || !existsSync(join(frei.pfad, INCOMPLETE_MARKER)))
        continue;
      inFlight.add(key);
      try {
        await rm(frei.pfad, { recursive: true, force: true });
        await mkdir(frei.pfad);
      } catch (error) {
        inFlight.delete(key);
        throw error;
      }
    }
    try {
      await writeFile(join(frei.pfad, INCOMPLETE_MARKER), "");
    } catch (error) {
      inFlight.delete(key);
      throw error;
    }
    return frei;
  }
  throw noFreeName(relPath);
};

/** Ends a claim. A complete download loses its marker. */
export const releaseDownloadFolder = async (
  pfad: string,
  complete: boolean,
): Promise<void> => {
  try {
    if (complete) await rm(join(pfad, INCOMPLETE_MARKER), { force: true });
  } finally {
    inFlight.delete(flightKey(pfad));
  }
};
