// src/core/library/trash.ts
// The app's own trash: files an update replaces are moved here instead of
// being deleted. Each library root has one, at <root>/.dlh-papierkorb, so a
// move stays a cheap rename on the same drive. trash.json in that folder
// lists every operation; `from` and `stored` are relative to the root with
// `/`. Nothing in the trash ends in .txt (song.txt is stored as
// song.txt.trashed), so no player reads the trash as songs.

import { randomUUID } from "node:crypto";
import {
  lstat,
  mkdir,
  readFile,
  rename as fsRename,
  rm,
  rmdir,
} from "node:fs/promises";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { codedError } from "../codedError.ts";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";

export const TRASH_DIR = ".dlh-papierkorb";
const INDEX = "trash.json";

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

const trashDir = (root: string) => join(root, TRASH_DIR);
const indexPath = (root: string) => join(trashDir(root), INDEX);
const abs = (root: string, rel: string) => join(root, ...rel.split("/"));

/** Operations of this process that are still moving; listTrash leaves them alone. */
const inFlight = new Set<string>();

const errnoCode = (error: unknown) => (error as NodeJS.ErrnoException)?.code;
const isLock = (error: unknown) =>
  ["EBUSY", "EPERM", "EACCES"].includes(errnoCode(error) ?? "");

const readIndex = async (root: string): Promise<StoredOp[]> => {
  let text: string;
  try {
    text = await readFile(indexPath(root), "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
  try {
    const value = JSON.parse(text);
    if (Array.isArray(value)) return value as StoredOp[];
  } catch {
    // Handled below.
  }
  // A broken index is set aside, not overwritten: the files stay in their
  // operation folders and the old index can still be read by hand.
  await fsRename(indexPath(root), `${indexPath(root)}.broken-${Date.now()}`);
  return [];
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
  return rel.split(sep).join("/");
};

const normalizeFrom = (from: string): string | null => {
  const parts = from.split(/[\\/]/).filter((part) => part && part !== ".");
  if (parts.length === 0 || parts.includes("..") || isAbsolute(from)) return null;
  return parts.join("/");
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
  rmdir(join(trashDir(root), id)).catch(() => {});

/**
 * Moves the files into a new operation folder of the root's trash. The
 * entry is written (pending) before the first rename. If a rename fails,
 * the files already moved go back, the entry is removed, and a locked file
 * throws `fileLocked`; other errors are rethrown as they are.
 */
export const moveToTrash = async (
  root: string,
  op: Omit<TrashOp, "id" | "at" | "items">,
  files: TrashFile[],
  fs: TrashFs = { rename: fsRename },
): Promise<TrashOp> => {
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
    await mkdir(join(trashDir(root), id), { recursive: true });
    const moved: (typeof planned)[number][] = [];
    try {
      for (const p of planned) {
        await fs.rename(p.source, abs(root, p.item.stored));
        moved.push(p);
      }
    } catch (error) {
      for (const p of moved.reverse())
        await fs.rename(abs(root, p.item.stored), p.source).catch(() => {});
      await updateIndex(root, async (ops) => ({
        ops: ops.filter((o) => o.id !== id),
        result: undefined,
      }));
      await dropEmptyOpDir(root, id);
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

/**
 * All finished operations, oldest first. Operations left pending by a crash
 * are cleaned up first: their files go back where the origin is free; what
 * cannot go back stays in the trash as a finished operation.
 */
export const listTrash = (root: string): Promise<TrashOp[]> =>
  updateIndex(root, async (ops) => {
    const kept: StoredOp[] = [];
    for (const op of ops) {
      if (op.status === "done" || inFlight.has(op.id)) {
        kept.push(op);
        continue;
      }
      const left: TrashItem[] = [];
      for (const item of op.items) {
        const stored = abs(root, item.stored);
        if (await isFree(stored)) continue; // never moved, or gone
        const origin = abs(root, item.from);
        const back =
          (await isFree(origin)) &&
          (await mkdir(dirname(origin), { recursive: true })
            .then(() => fsRename(stored, origin))
            .then(
              () => true,
              () => false,
            ));
        if (!back) left.push(item);
      }
      if (left.length > 0) kept.push({ ...op, items: left, status: "done" });
      else await dropEmptyOpDir(root, op.id);
    }
    return { ops: kept, result: kept.filter((o) => o.status === "done").map(publicOp) };
  });

/**
 * Puts all files of one operation back. If any origin is taken, nothing is
 * moved and the taken origins come back as `blocked`.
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
    try {
      for (const item of present) {
        await mkdir(dirname(abs(root, item.from)), { recursive: true });
        await fs.rename(abs(root, item.stored), abs(root, item.from));
        back.push(item);
      }
    } catch (error) {
      for (const item of back.reverse())
        await fs.rename(abs(root, item.from), abs(root, item.stored)).catch(() => {});
      throw isLock(error) ? codedError("fileLocked") : error;
    }
    await rm(join(trashDir(root), op.id), { recursive: true, force: true });
    return {
      ops: ops.filter((o) => o.id !== opId),
      result: { restored: back.length, blocked: [] },
    };
  });

/** Deletes the chosen finished operations for good, or all of them. */
export const deleteTrash = (root: string, opIds: string[] | "all"): Promise<void> =>
  updateIndex(root, async (ops) => {
    const chosen = (o: StoredOp) =>
      !inFlight.has(o.id) && (opIds === "all" || opIds.includes(o.id));
    for (const op of ops.filter(chosen))
      await rm(join(trashDir(root), op.id), { recursive: true, force: true });
    return { ops: ops.filter((o) => !chosen(o)), result: undefined };
  });
