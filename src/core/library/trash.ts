// src/core/library/trash.ts
// The app's own trash: files an update replaces are moved here instead of
// being deleted. Each library root has one, at <root>/.dlh-papierkorb, so a
// move stays a cheap rename on the same drive. trash.json in that folder
// lists every operation; `from` and `stored` are relative to the root with
// `/`. Nothing in the trash ends in .txt (song.txt is stored as
// song.txt.trashed), so no player reads the trash as songs.
//
// trash.json is a file on disk anyone can edit, and the folders around it
// can be replaced by links, so nothing is trusted:
// - every entry is validated before the trash acts on it; an entry whose
//   paths could leave the trash or the root, whose id is taken twice, or
//   whose folder or files are links, is moved to trash.invalid.json and
//   never touched again;
// - a linked trash folder stops every operation;
// - a file only goes back to an origin whose real path lies in the root.

import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  copyFile,
  link as fsLink,
  lstat,
  mkdir,
  realpath,
  rename as fsRename,
  rm,
  rmdir,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import {
  atomicWrite,
  readJsonArray,
  serializeFile,
} from "../storage/atomicFile.ts";
import {
  errnoCode,
  isFile,
  isFree,
  codeFsError,
  lstatOrNull,
  relativeSlashed,
  samePath,
} from "../storage/fsUtil.ts";
import { isWithin } from "../storage/paths.ts";

export const TRASH_DIR = ".dlh-papierkorb";
const INDEX = "trash.json";
const INVALID = "trash.invalid.json";

/** True for the trash folder; every library walker skips it. */
export const isTrashDir = (name: string): boolean =>
  name.toLowerCase() === TRASH_DIR;

/** videoGapFix: the old song file of the library repair (videoGapFix.ts). */
export type TrashReason =
  | "usdbText"
  | "usdbMedia"
  | "usdbStems"
  | "videoGapFix";
export type TrashItem = { from: string; stored: string; size: number };
export type TrashOp = {
  id: string;
  at: string;
  reason: TrashReason;
  song: { artist: string; title: string; relDir: string };
  items: TrashItem[];
};

/** A file to trash: an absolute path inside the root, or a temporary copy recorded under its origin `from` (root-relative). */
export type TrashFile = string | { file: string; from: string };

/**
 * Injectable file moves (for tests). `rename` moves into the trash, whose
 * targets are fresh slots; `place` moves out of it and must never replace
 * an existing file (default: placeBack); `replace` copies a stored file over
 * an existing one in a single step (default: replaceWithCopy).
 */
export type TrashFs = {
  rename: (from: string, to: string) => Promise<void>;
  place?: (from: string, to: string) => Promise<void>;
  replace?: (from: string, to: string) => Promise<void>;
  /** Removes an operation folder after restoreTrashOver (default: rm -r). */
  removeDir?: (path: string) => Promise<void>;
};

/** Removes a folder with its content; injectable for tests. */
type RemoveDir = (path: string) => Promise<void>;

const removeTree: RemoveDir = (path) => rm(path, { recursive: true, force: true });

/** "pending" is written before the first rename, "done" after the last. */
type StoredOp = TrashOp & { status: "pending" | "done" };

/** Valid operations plus the ids that quarantined entries also name. */
type Index = { ops: StoredOp[]; foreign: Set<string> };

const ID = /^[\w-]+$/;

const trashDir = (root: string) => join(root, TRASH_DIR);
const indexPath = (root: string) => join(trashDir(root), INDEX);


/**
 * Absolute path of a root-relative `/` path. Second guard after index
 * validation: a result that is the root itself or lies outside it throws.
 */
const abs = (root: string, rel: string): string => {
  const path = join(root, ...rel.split("/"));
  if (!isWithin(root, path, { strict: true }))
    throw new Error(`Trash path leaves the library folder: ${rel}`);
  return path;
};

const opDir = (root: string, id: string): string => {
  if (!ID.test(id)) throw new Error(`Invalid trash operation id: ${id}`);
  return join(trashDir(root), id);
};

/** Operations of this process that are still moving; listTrash leaves them alone. */
const inFlight = new Set<string>();

/**
 * True when the real path of the target's deepest existing ancestor (the
 * target itself if it exists) lies in the real root, so no link on the way
 * leads out of the library.
 */
const isInside = async (root: string, target: string): Promise<boolean> => {
  try {
    const realRoot = await realpath(root);
    let path = target;
    while (await isFree(path)) {
      const up = dirname(path);
      if (up === path) return false;
      path = up;
    }
    return isWithin(realRoot, await realpath(path));
  } catch {
    return false;
  }
};

/** A linked trash folder could send every operation outside the root. */
const checkTrashDir = async (root: string): Promise<void> => {
  const info = await lstatOrNull(trashDir(root));
  if (info && (info.isSymbolicLink() || !info.isDirectory()))
    throw new Error(`The trash folder is not a plain folder: ${trashDir(root)}`);
};

/** Normalized root-relative path, or null for anything that could escape or is not plain. */
const normalizeFrom = (from: string): string | null => {
  if (isAbsolute(from)) return null;
  const parts = from.split(/[\\/]/).filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === ".." || part.includes(":")))
    return null;
  return parts.join("/");
};

const isSegment = (name: string) =>
  name !== "" && name !== "." && name !== ".." && !/[\\/:]/.test(name);

const validItem = (id: string, item: unknown): boolean => {
  if (!item || typeof item !== "object") return false;
  const { from, stored, size } = item as Record<string, unknown>;
  if (typeof from !== "string" || normalizeFrom(from) !== from) return false;
  if (typeof size !== "number") return false;
  const prefix = `${TRASH_DIR}/${id}/`;
  return (
    typeof stored === "string" &&
    stored.startsWith(prefix) &&
    isSegment(stored.slice(prefix.length))
  );
};

const validShape = (value: unknown): value is StoredOp => {
  if (!value || typeof value !== "object") return false;
  const op = value as Record<string, unknown>;
  return (
    typeof op.id === "string" &&
    ID.test(op.id) &&
    (op.status === "pending" || op.status === "done") &&
    typeof op.at === "string" &&
    Array.isArray(op.items) &&
    op.items.every((item) => validItem(op.id as string, item))
  );
};

/** The op folder, if present, is a real folder and each stored file, if present, a regular file. */
const validOnDisk = async (root: string, op: StoredOp): Promise<boolean> => {
  const dir = await lstatOrNull(opDir(root, op.id));
  if (!dir) return true;
  if (dir.isSymbolicLink() || !dir.isDirectory()) return false;
  for (const item of op.items) {
    const file = await lstatOrNull(abs(root, item.stored));
    if (file && !file.isFile()) return false;
  }
  return true;
};

/** Entries quarantined so far. A broken file is set aside; read errors other than a missing file are thrown. */
const readInvalid = (root: string): Promise<unknown[]> =>
  readJsonArray(
    join(trashDir(root), INVALID),
    join(trashDir(root), `trash.invalid.broken-${Date.now()}.json`),
  );

const idOf = (entry: unknown) =>
  entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string"
    ? (entry as { id: string }).id
    : null;

const readIndex = async (root: string): Promise<Index> => {
  // A broken index is set aside, not overwritten: the files stay in their
  // operation folders and the old index can still be read by hand.
  const value = await readJsonArray(indexPath(root));
  const ops: StoredOp[] = [];
  const invalid: unknown[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (validShape(entry) && !seen.has(entry.id) && (await validOnDisk(root, entry))) {
      seen.add(entry.id);
      ops.push(entry);
    } else invalid.push(entry);
  }
  let quarantined = await readInvalid(root);
  if (invalid.length > 0) {
    quarantined = [...quarantined, ...invalid];
    await atomicWrite(join(trashDir(root), INVALID), JSON.stringify(quarantined, null, 2));
    // Rewrite the index at once, so a failing caller cannot quarantine the same entry twice.
    await atomicWrite(indexPath(root), JSON.stringify(ops, null, 2));
  }
  const foreign = new Set(
    quarantined.map(idOf).filter((id): id is string => id !== null),
  );
  return { ops, foreign };
};

/** Read-modify-write of trash.json, serialized per root. */
const updateIndex = <T>(
  root: string,
  change: (ops: StoredOp[], foreign: Set<string>) => Promise<{ ops: StoredOp[]; result: T }>,
): Promise<T> =>
  serializeFile(indexPath(root), async () => {
    await checkTrashDir(root);
    const before = await readIndex(root);
    const { ops, result } = await change(before.ops, before.foreign);
    // Reading an empty trash must not create the folder.
    if (before.ops.length === 0 && ops.length === 0 && (await isFree(indexPath(root))))
      return result;
    await mkdir(trashDir(root), { recursive: true });
    await atomicWrite(indexPath(root), JSON.stringify(ops, null, 2));
    return result;
  });

const publicOp = ({ status: _status, ...op }: StoredOp): TrashOp => op;

/** Root-relative `/` path, or null when the path is not inside the root. */
const relativeTo = (root: string, path: string): string | null => {
  if (!isWithin(root, path, { strict: true })) return null;
  return normalizeFrom(relativeSlashed(root, path));
};

const storedName = (from: string): string => {
  const name = from.slice(from.lastIndexOf("/") + 1);
  return name.toLowerCase().endsWith(".txt") ? `${name}.trashed` : name;
};

const makeId = (at: string) =>
  `${at.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;

/** Removes the operation folder if nothing is left in it. */
const dropEmptyOpDir = (root: string, id: string) =>
  rmdir(opDir(root, id)).catch(() => {});

/**
 * Removes an operation's files. A folder that a quarantined entry also
 * names loses only the files this entry lists; otherwise it goes as a whole.
 */
const removeOpFiles = async (
  root: string,
  op: StoredOp,
  foreign: Set<string>,
  removeDir: RemoveDir,
) => {
  if (!foreign.has(op.id)) {
    await removeDir(opDir(root, op.id));
    return;
  }
  for (const item of op.items)
    await unlink(abs(root, item.stored)).catch((error) => {
      if (errnoCode(error) !== "ENOENT") throw error;
    });
  await dropEmptyOpDir(root, op.id);
};

/**
 * Moves a file to a target that must not exist, without ever replacing one
 * (fs.rename replaces an existing file on Windows). A hard link fails with
 * EEXIST when the target exists; where links are unavailable (exFAT, FAT,
 * some network drives) an exclusive copy does the same. The source is
 * removed only after the target exists; if that fails, the target is removed
 * again and the error is thrown, so the file always stays in one place.
 */
export const placeBack = async (
  from: string,
  to: string,
  link: (from: string, to: string) => Promise<void> = fsLink,
): Promise<void> => {
  try {
    await link(from, to);
  } catch (error) {
    if (errnoCode(error) === "EEXIST") throw error;
    await copyFile(from, to, constants.COPYFILE_EXCL);
  }
  try {
    await unlink(from);
  } catch (error) {
    await unlink(to).catch(() => {});
    throw error;
  }
};

/**
 * Copies `from` over the existing file `to` in one step: a sibling
 * temporary copy is renamed over it, so `to` holds the old or the new bytes
 * at every moment, never nothing. `from` stays.
 */
export const replaceWithCopy = async (from: string, to: string): Promise<void> => {
  const temporary = `${to}.${randomUUID()}.tmp`;
  try {
    await copyFile(from, temporary, constants.COPYFILE_EXCL);
    await fsRename(temporary, to);
  } finally {
    await rm(temporary, { force: true });
  }
};

/** Puts one trashed file back at its origin; false if the origin is taken, leads out of the root, or the move fails. */
const tryPlaceBack = async (root: string, item: TrashItem): Promise<boolean> => {
  const origin = abs(root, item.from);
  if (!(await isFree(origin)) || !(await isInside(root, origin))) return false;
  try {
    await mkdir(dirname(origin), { recursive: true });
    await placeBack(abs(root, item.stored), origin);
    return true;
  } catch {
    return false;
  }
};

/**
 * Settles operations left pending by a crash: their files go back where the
 * origin is free; what cannot go back stays in the trash as a finished
 * operation. Operations still moving in this process are kept as they are.
 */
const settlePending = async (root: string, ops: StoredOp[]): Promise<StoredOp[]> => {
  const kept: StoredOp[] = [];
  for (const op of ops) {
    if (op.status === "done" || inFlight.has(op.id)) {
      kept.push(op);
      continue;
    }
    const left: TrashItem[] = [];
    for (const item of op.items) {
      if (await isFree(abs(root, item.stored))) continue; // never moved, or gone
      if (!(await tryPlaceBack(root, item))) left.push(item);
    }
    if (left.length > 0) kept.push({ ...op, items: left, status: "done" });
    else await dropEmptyOpDir(root, op.id);
  }
  return kept;
};

/**
 * Moves the files into a new operation folder of the root's trash. The
 * entry is written (pending) before the first rename. If a rename fails,
 * the files already moved go back (never over a file that appeared at the
 * origin meanwhile) and the entry is removed; a file whose way back fails
 * stays in the trash under a finished entry, so it is never lost. A locked
 * file throws `fileLocked`; other errors are rethrown.
 */
export const moveToTrash = async (
  root: string,
  op: Omit<TrashOp, "id" | "at" | "items">,
  files: TrashFile[],
  fs: TrashFs = { rename: fsRename },
): Promise<TrashOp> => {
  if (files.length === 0) throw new Error("Nothing to move to the trash.");
  const place = fs.place ?? placeBack;
  const at = new Date().toISOString();
  const id = makeId(at);
  const used = new Set<string>();
  const planned: { source: string; item: TrashItem }[] = [];
  for (const entry of files) {
    const source = typeof entry === "string" ? entry : entry.file;
    const from =
      typeof entry === "string"
        ? relativeTo(root, entry)
        : relativeTo(root, source) && normalizeFrom(entry.from);
    if (!from || !(await isInside(root, dirname(source))))
      throw new Error(`Not inside the library folder: ${source}`);
    let name = storedName(from);
    for (let n = 2; used.has(name.toLowerCase()); n++)
      name = `${n}-${storedName(from)}`;
    used.add(name.toLowerCase());
    const { size } = await lstat(source);
    planned.push({ source, item: { from, stored: `${TRASH_DIR}/${id}/${name}`, size } });
  }
  const trashOp: StoredOp = {
    id,
    at,
    reason: op.reason,
    song: op.song,
    items: planned.map((p) => p.item),
    status: "pending",
  };
  inFlight.add(id);
  try {
    await updateIndex(root, async (ops) => ({ ops: [...ops, trashOp], result: undefined }));
    await mkdir(opDir(root, id), { recursive: true });
    const moved: (typeof planned)[number][] = [];
    try {
      for (const p of planned) {
        await fs.rename(p.source, abs(root, p.item.stored));
        moved.push(p);
      }
    } catch (error) {
      const stranded: TrashItem[] = [];
      for (const p of moved.reverse())
        await place(abs(root, p.item.stored), p.source).catch(() => {
          stranded.unshift(p.item);
        });
      await updateIndex(root, async (ops) => ({
        ops:
          stranded.length > 0
            ? ops.map((o) =>
                o.id === id ? { ...o, items: stranded, status: "done" as const } : o,
              )
            : ops.filter((o) => o.id !== id),
        result: undefined,
      }));
      if (stranded.length === 0) await dropEmptyOpDir(root, id);
      throw codeFsError(error);
    }
    await updateIndex(root, async (ops) => ({
      ops: ops.map((o) => (o.id === id ? { ...o, status: "done" as const } : o)),
      result: undefined,
    }));
  } finally {
    inFlight.delete(id);
  }
  return publicOp(trashOp);
};

/** All finished operations, oldest first; crash leftovers are settled first. */
export const listTrash = (root: string): Promise<TrashOp[]> =>
  updateIndex(root, async (ops) => {
    const kept = await settlePending(root, ops);
    return { ops: kept, result: kept.filter((o) => o.status === "done").map(publicOp) };
  });

/**
 * Puts all files of one operation back, never over an existing file and
 * never through a link out of the root. If any origin is taken or leads
 * out, nothing is moved and those origins come back as `blocked`; one taken
 * between the check and the move blocks the same way, after the files
 * already restored went back into the trash.
 */
export const restoreTrash = (
  root: string,
  opId: string,
  fs: TrashFs = { rename: fsRename },
): Promise<{ restored: number; blocked: string[] }> =>
  updateIndex(root, async (ops, foreign) => {
    const place = fs.place ?? placeBack;
    const op = ops.find((o) => o.id === opId && o.status === "done");
    if (!op) throw new Error(`Unknown trash operation: ${opId}`);
    const blocked: string[] = [];
    for (const item of op.items) {
      const origin = abs(root, item.from);
      if (!(await isFree(origin)) || !(await isInside(root, origin))) blocked.push(item.from);
    }
    if (blocked.length > 0) return { ops, result: { restored: 0, blocked } };
    const present: TrashItem[] = [];
    for (const item of op.items)
      if (!(await isFree(abs(root, item.stored)))) present.push(item);
    const back: TrashItem[] = [];
    for (const item of present) {
      try {
        await mkdir(dirname(abs(root, item.from)), { recursive: true });
        await place(abs(root, item.stored), abs(root, item.from));
        back.push(item);
      } catch (error) {
        // The way back into the trash is the slot just vacated, so rename is safe.
        for (const done of back.reverse())
          await fs.rename(abs(root, done.from), abs(root, done.stored)).catch(() => {});
        if (errnoCode(error) === "EEXIST")
          return { ops, result: { restored: 0, blocked: [item.from] } };
        throw codeFsError(error);
      }
    }
    await removeOpFiles(root, op, foreign, removeTree);
    return {
      ops: ops.filter((o) => o.id !== opId),
      result: { restored: back.length, blocked: [] },
    };
  });

/**
 * Puts a copy of `file` (inside the root) into the trash under its own
 * origin; the file itself stays. The first half of a song file swap: the
 * folder keeps its song file while the text that is about to be replaced is
 * already safe. A crash in between leaves at most a "<name>.<id>.copy" next
 * to it.
 */
export const copyToTrash = async (
  root: string,
  op: Omit<TrashOp, "id" | "at" | "items">,
  file: string,
  fs?: TrashFs,
): Promise<TrashOp> => {
  const from = relativeTo(root, file);
  if (!from) throw new Error(`Not inside the library folder: ${file}`);
  const copy = `${file}.${randomUUID().slice(0, 8)}.copy`;
  await copyFile(file, copy, constants.COPYFILE_EXCL);
  try {
    return await moveToTrash(root, op, [{ file: copy, from }], fs);
  } finally {
    await rm(copy, { force: true });
  }
};

/**
 * The second half of a song file swap: the single file of an operation goes
 * back over the file now at its origin. The origin must be `target` (the
 * song file the caller means; another origin is `blocked` and nothing is
 * touched) and a regular file inside the root. The stored file is copied
 * over it in one rename, and only then does the operation leave the trash:
 * a crash in between leaves the restored text in the folder and a duplicate
 * in the trash, never a folder without its song file. Once the copy is in
 * place the restore counts: a failing cleanup only leaves the duplicate
 * listed. `restored: 0` when the stored file is gone; nothing changes.
 */
export const restoreTrashOver = (
  root: string,
  opId: string,
  target: string,
  fs: TrashFs = { rename: fsRename },
): Promise<{ restored: number; blocked: string[] }> =>
  updateIndex(root, async (ops, foreign) => {
    const replace = fs.replace ?? replaceWithCopy;
    const op = ops.find((o) => o.id === opId && o.status === "done");
    if (!op) throw new Error(`Unknown trash operation: ${opId}`);
    const [item] = op.items;
    if (op.items.length !== 1 || !item)
      throw new Error(`Not a single-file trash operation: ${opId}`);
    const origin = abs(root, item.from);
    if (
      !samePath(origin, target) ||
      !(await isFile(origin)) ||
      !(await isInside(root, origin))
    )
      return { ops, result: { restored: 0, blocked: [item.from] } };
    const stored = abs(root, item.stored);
    if (!(await isFile(stored))) return { ops, result: { restored: 0, blocked: [] } };
    try {
      // The target's spelling: NTFS would rename to the stored one's case.
      await replace(stored, target);
    } catch (error) {
      throw codeFsError(error);
    }
    const result = { restored: 1, blocked: [] };
    try {
      await removeOpFiles(root, op, foreign, fs.removeDir ?? removeTree);
    } catch {
      const rest = await leftover(root, op).catch(() => op);
      return {
        ops: ops.flatMap((o) => (o.id !== opId ? [o] : rest ? [rest] : [])),
        result,
      };
    }
    return { ops: ops.filter((o) => o.id !== opId), result };
  });

/** What is left of an operation after a failed removal, or null if nothing. */
const leftover = async (root: string, op: StoredOp): Promise<StoredOp | null> => {
  const items: TrashItem[] = [];
  for (const item of op.items)
    if (!(await isFree(abs(root, item.stored)))) items.push(item);
  if (items.length > 0) return { ...op, items };
  await dropEmptyOpDir(root, op.id);
  return null;
};

/**
 * Deletes the chosen finished operations for good, or all of them. Crash
 * leftovers are settled first, so their files go back instead of away.
 * A failing operation does not stop the others: the index is written for
 * what really happened, then the first failure is thrown, coded as every
 * trash call codes it (codeFsError: `fileLocked`, `trashAccessDenied`).
 */
export const deleteTrash = async (
  root: string,
  opIds: string[] | "all",
  fs: { removeDir: RemoveDir } = { removeDir: removeTree },
): Promise<void> => {
  const failure = await updateIndex(root, async (ops, foreign) => {
    const settled = await settlePending(root, ops);
    const chosen = (o: StoredOp) =>
      o.status === "done" &&
      !inFlight.has(o.id) &&
      (opIds === "all" || opIds.includes(o.id));
    const kept: StoredOp[] = [];
    let first: { error: unknown } | null = null;
    for (const op of settled) {
      if (!chosen(op)) {
        kept.push(op);
        continue;
      }
      try {
        await removeOpFiles(root, op, foreign, fs.removeDir);
      } catch (error) {
        first ??= { error };
        const rest = await leftover(root, op);
        if (rest) kept.push(rest);
      }
    }
    return { ops: kept, result: first };
  });
  if (!failure) return;
  const { error } = failure;
  throw codeFsError(error);
};
