// src/core/library/trash.ts
// The app's own trash: files an update replaces are moved here instead of
// being deleted. Each library root has one, at <root>/.dlh-papierkorb, so a
// move stays a cheap rename on the same drive. trash.json in that folder
// lists every operation; `from` and `stored` are relative to the root with
// `/`. Nothing in the trash ends in .txt (song.txt is stored as
// song.txt.trashed), so no player reads the trash as songs.
//
// trash.json is a file on disk anyone can edit, so every entry is validated
// before the trash acts on it: an entry whose paths could leave the trash
// or the root is moved to trash.invalid.json and never touched again.

import { constants } from "node:fs";
import { randomUUID } from "node:crypto";
import {
  copyFile,
  link as fsLink,
  lstat,
  mkdir,
  readFile,
  rename as fsRename,
  rm,
  rmdir,
  unlink,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { codedError } from "../codedError.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";

export const TRASH_DIR = ".dlh-papierkorb";
const INDEX = "trash.json";
const INVALID = "trash.invalid.json";

/** True for the trash folder; every library walker skips it. */
export const isTrashDir = (name: string): boolean =>
  name.toLowerCase() === TRASH_DIR;

export type TrashReason = "usdbText" | "usdbMedia" | "usdbStems";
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

export type TrashFs = {
  rename: (from: string, to: string) => Promise<void>;
};

/** "pending" is written before the first rename, "done" after the last. */
type StoredOp = TrashOp & { status: "pending" | "done" };

const ID = /^[\w-]+$/;

const trashDir = (root: string) => join(root, TRASH_DIR);
const indexPath = (root: string) => join(trashDir(root), INDEX);

/**
 * Absolute path of a root-relative `/` path. Second guard after index
 * validation: a result that is the root itself or lies outside it throws.
 */
const abs = (root: string, rel: string): string => {
  const path = join(root, ...rel.split("/"));
  const back = relative(root, path);
  if (!back || back.startsWith("..") || isAbsolute(back))
    throw new Error(`Trash path leaves the library folder: ${rel}`);
  return path;
};

const opDir = (root: string, id: string): string => {
  if (!ID.test(id)) throw new Error(`Invalid trash operation id: ${id}`);
  return join(trashDir(root), id);
};

/** Operations of this process that are still moving; listTrash leaves them alone. */
const inFlight = new Set<string>();

const errnoCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const isLock = (error: unknown) =>
  ["EBUSY", "EPERM", "EACCES"].includes(errnoCode(error) ?? "");

/** Normalized root-relative path, or null for anything that could escape or is not plain. */
const normalizeFrom = (from: string): string | null => {
  if (isAbsolute(from)) return null;
  const parts = from.split(/[\\/]/).filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.some((part) => part === ".." || part.includes(":")))
    return null;
  return parts.join("/");
};

const isSegment = (name: string) =>
  name !== "" &&
  name !== "." &&
  name !== ".." &&
  !/[\\/:]/.test(name);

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

const validOp = (value: unknown): value is StoredOp => {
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

/** Appends entries to trash.invalid.json; they are kept for a human, never acted on. */
const quarantine = async (root: string, entries: unknown[]): Promise<void> => {
  const path = join(trashDir(root), INVALID);
  let kept: unknown[] = [];
  try {
    const old = JSON.parse(await readFile(path, "utf8"));
    if (Array.isArray(old)) kept = old;
  } catch {
    // Missing or unreadable: start a new list.
  }
  await atomicWrite(path, JSON.stringify([...kept, ...entries], null, 2));
};

const readIndex = async (root: string): Promise<StoredOp[]> => {
  let text: string;
  try {
    text = await readFile(indexPath(root), "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    value = undefined;
  }
  if (!Array.isArray(value)) {
    // A broken index is set aside, not overwritten: the files stay in their
    // operation folders and the old index can still be read by hand.
    await fsRename(indexPath(root), `${indexPath(root)}.broken-${Date.now()}`);
    return [];
  }
  const invalid = value.filter((op) => !validOp(op));
  if (invalid.length > 0) await quarantine(root, invalid);
  return value.filter(validOp);
};

/** Read-modify-write of trash.json, serialized per root. */
const updateIndex = <T>(
  root: string,
  change: (ops: StoredOp[]) => Promise<{ ops: StoredOp[]; result: T }>,
): Promise<T> =>
  serializeFile(indexPath(root), async () => {
    const before = await readIndex(root);
    const { ops, result } = await change(before);
    // Reading an empty trash must not create the folder.
    if (before.length === 0 && ops.length === 0 && (await isFree(indexPath(root))))
      return result;
    await mkdir(trashDir(root), { recursive: true });
    await atomicWrite(indexPath(root), JSON.stringify(ops, null, 2));
    return result;
  });

const publicOp = ({ status: _status, ...op }: StoredOp): TrashOp => op;

/** Root-relative `/` path, or null when the path is not inside the root. */
const relativeTo = (root: string, path: string): string | null => {
  const rel = relative(root, path);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null;
  return normalizeFrom(rel.split(sep).join("/"));
};

const storedName = (from: string): string => {
  const name = from.slice(from.lastIndexOf("/") + 1);
  return name.toLowerCase().endsWith(".txt") ? `${name}.trashed` : name;
};

const makeId = (at: string) =>
  `${at.replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;

const isFree = (path: string): Promise<boolean> =>
  lstat(path).then(
    () => false,
    (error) => errnoCode(error) === "ENOENT",
  );

/** Removes the operation folder if nothing is left in it. */
const dropEmptyOpDir = (root: string, id: string) =>
  rmdir(opDir(root, id)).catch(() => {});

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

/** Puts one trashed file back at its origin; false if the origin is taken or the move fails. */
const tryPlaceBack = async (root: string, item: TrashItem): Promise<boolean> => {
  const origin = abs(root, item.from);
  if (!(await isFree(origin))) return false;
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
 * the files already moved go back and the entry is removed; a file whose
 * way back fails too stays in the trash under a finished entry, so it is
 * never lost. A locked file throws `fileLocked`; other errors are rethrown.
 */
export const moveToTrash = async (
  root: string,
  op: Omit<TrashOp, "id" | "at" | "items">,
  files: TrashFile[],
  fs: TrashFs = { rename: fsRename },
): Promise<TrashOp> => {
  if (files.length === 0) throw new Error("Nothing to move to the trash.");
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
    if (!from) throw new Error(`Not inside the library folder: ${source}`);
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
        await fs.rename(abs(root, p.item.stored), p.source).catch(() => {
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
      throw isLock(error) ? codedError("fileLocked") : error;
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
 * Puts all files of one operation back, never over an existing file. If any
 * origin is taken, nothing is moved and the taken origins come back as
 * `blocked`; one taken between the check and the move blocks the same way,
 * after the files already restored went back into the trash.
 */
export const restoreTrash = (
  root: string,
  opId: string,
  fs: TrashFs = { rename: fsRename },
): Promise<{ restored: number; blocked: string[] }> =>
  updateIndex(root, async (ops) => {
    const op = ops.find((o) => o.id === opId && o.status === "done");
    if (!op) throw new Error(`Unknown trash operation: ${opId}`);
    const blocked: string[] = [];
    for (const item of op.items)
      if (!(await isFree(abs(root, item.from)))) blocked.push(item.from);
    if (blocked.length > 0) return { ops, result: { restored: 0, blocked } };
    const present: TrashItem[] = [];
    for (const item of op.items)
      if (!(await isFree(abs(root, item.stored)))) present.push(item);
    const back: TrashItem[] = [];
    for (const item of present) {
      try {
        await mkdir(dirname(abs(root, item.from)), { recursive: true });
        await placeBack(abs(root, item.stored), abs(root, item.from));
        back.push(item);
      } catch (error) {
        // The way back into the trash is our own fresh slot, so rename is safe.
        for (const done of back.reverse())
          await fs.rename(abs(root, done.from), abs(root, done.stored)).catch(() => {});
        if (errnoCode(error) === "EEXIST")
          return { ops, result: { restored: 0, blocked: [item.from] } };
        throw isLock(error) ? codedError("fileLocked") : error;
      }
    }
    await rm(opDir(root, op.id), { recursive: true, force: true });
    return {
      ops: ops.filter((o) => o.id !== opId),
      result: { restored: back.length, blocked: [] },
    };
  });

/**
 * Deletes the chosen finished operations for good, or all of them. Crash
 * leftovers are settled first, so their files go back instead of away.
 */
export const deleteTrash = (root: string, opIds: string[] | "all"): Promise<void> =>
  updateIndex(root, async (ops) => {
    const settled = await settlePending(root, ops);
    const chosen = (o: StoredOp) =>
      o.status === "done" &&
      !inFlight.has(o.id) &&
      (opIds === "all" || opIds.includes(o.id));
    for (const op of settled.filter(chosen))
      await rm(opDir(root, op.id), { recursive: true, force: true });
    return { ops: settled.filter((o) => !chosen(o)), result: undefined };
  });
