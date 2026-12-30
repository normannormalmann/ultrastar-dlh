import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { errnoCode, lockPath, pathKey } from "./fsUtil.ts";

const pending = new Map<string, Promise<unknown>>();

/**
 * Serialize read/modify/write transactions by path; a failure never poisons
 * the next write. Every spelling of one file shares one queue: the key is
 * the real path of its folder (lockPath: through junctions, subst drives
 * and 8.3 short names), compared as pathKey (any case on Windows).
 */
export const serializeFile = <T>(
  path: string,
  operation: () => Promise<T>,
): Promise<T> => {
  const key = pathKey(lockPath(path));
  const next = (pending.get(key) ?? Promise.resolve())
    .catch(() => {})
    .then(operation);
  pending.set(key, next);
  void next
    .finally(() => {
      if (pending.get(key) === next) pending.delete(key);
    })
    .catch(() => {});
  return next;
};

/**
 * A unique sibling temporary file keeps the previous file intact on failed
 * writes. Strings are written as UTF-8, bytes verbatim.
 */
export const atomicWrite = async (
  path: string,
  contents: string | Uint8Array,
): Promise<void> => {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(
      temporary,
      contents,
      typeof contents === "string"
        ? { encoding: "utf8", mode: 0o600 }
        : { mode: 0o600 },
    );
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
};

/**
 * A JSON array file: [] when it does not exist. A file that is not a JSON
 * array is set aside to `aside` (default "<path>.broken-<ms>") rather than
 * lost, and reads as []. Other read errors are thrown.
 */
export const readJsonArray = async (
  path: string,
  aside = `${path}.broken-${Date.now()}`,
): Promise<unknown[]> => {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return [];
    throw error;
  }
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value)) return value;
  } catch {
    // Set aside below.
  }
  await rename(path, aside);
  return [];
};

export const writeJson = (path: string, value: unknown): Promise<void> => {
  const snapshot = JSON.stringify(value, null, 2);
  return serializeFile(path, () => atomicWrite(path, snapshot));
};

export const flushWrites = async (): Promise<void> => {
  await Promise.all([...pending.values()]);
};
