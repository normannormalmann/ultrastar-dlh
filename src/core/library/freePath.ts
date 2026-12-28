import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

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
