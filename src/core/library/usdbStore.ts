// src/core/library/usdbStore.ts
// The two logs of the USDB update run, one JSON record per line. Results are
// a cache of what was checked; the applied log is what undo works from and is
// only ever appended to.

import { appendFile, open, readFile } from "node:fs/promises";
import { atomicWrite, serializeFile } from "../storage/atomicFile.ts";
import { errnoCode } from "../storage/fsUtil.ts";
import type { UsdbCategory, UsdbFact } from "./usdbClassify.ts";
import { resultKey, type UsdbResultKey } from "./usdbKeys.ts";

export { resultKey, type UsdbResultKey };

export type UsdbResult = {
  key: UsdbResultKey;
  rootId: string;
  relDir: string;
  apiId: number;
  artist: string;
  title: string;
  checkedAt: string;
  outcome: "classified" | "error" | "resolved";
  category?: UsdbCategory;
  unambiguous?: boolean;
  facts?: UsdbFact[];
  /**
   * localEdited with a readable baseline: what the user (baseline -> local
   * file) and USDB (baseline -> USDB) each changed, for the panel's wording.
   */
  sides?: { local: UsdbFact[]; remote: UsdbFact[] };
  localRevision?: string;
  remoteRevision?: string;
  errorCode?: string;
};

export type UsdbAppliedEntry = {
  at: string;
  key: UsdbResultKey;
  category: UsdbCategory;
  auto: boolean;
  trashOpIds: string[];
  rootId: string;
  writtenRevision: string;
  baselineBefore: string | null;
  /** The song file the update wrote. */
  songFile: string;
  undoneAt?: string;
};

const RECHECK_AFTER_MS = 30 * 24 * 60 * 60 * 1000;

/** True if the file's last line was cut off, as after a crash mid-append. */
const endsMidLine = async (file: string): Promise<boolean> => {
  let handle: Awaited<ReturnType<typeof open>>;
  try {
    handle = await open(file, "r");
  } catch (error) {
    if (errnoCode(error) === "ENOENT") return false;
    throw error;
  }
  try {
    const { size } = await handle.stat();
    if (size === 0) return false;
    const last = Buffer.alloc(1);
    await handle.read(last, 0, 1, size - 1);
    return last[0] !== 0x0a;
  } finally {
    await handle.close();
  }
};

const appendLine = (file: string, record: unknown): Promise<void> => {
  const line = `${JSON.stringify(record)}\n`;
  return serializeFile(file, async () => {
    // Without the newline the new record would be glued to the torn one.
    const lead = (await endsMidLine(file)) ? "\n" : "";
    await appendFile(file, lead + line, { encoding: "utf8", mode: 0o600 });
  });
};

/** The records of a log; lines that are not one are skipped. */
const parseLines = <T>(
  text: string,
  isRecord: (value: Partial<T>) => boolean,
): T[] => {
  const records: T[] = [];
  for (const line of text.split("\n")) {
    try {
      const value: unknown = JSON.parse(line);
      if (typeof value === "object" && value !== null && isRecord(value))
        records.push(value as T);
    } catch {
      // Blank or torn line.
    }
  }
  return records;
};

/** The last line per key wins. */
const latestResults = (text: string): Map<UsdbResultKey, UsdbResult> =>
  new Map(
    parseLines<UsdbResult>(
      text,
      (r) => typeof r.key === "string" && typeof r.checkedAt === "string",
    ).map((r) => [r.key, r]),
  );

export const appendResult = (file: string, result: UsdbResult): Promise<void> =>
  appendLine(file, result);

/** A missing or unreadable file means nothing has been checked yet. */
export const loadResults = (
  file: string,
): Promise<Map<UsdbResultKey, UsdbResult>> =>
  serializeFile(file, async () => {
    try {
      return latestResults(await readFile(file, "utf8"));
    } catch {
      return new Map<UsdbResultKey, UsdbResult>();
    }
  });

/** Rewrites the results with one line per key. */
export const compactResults = (file: string): Promise<void> =>
  serializeFile(file, async () => {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch {
      return;
    }
    const lines = [...latestResults(text).values()].map(
      (r) => `${JSON.stringify(r)}\n`,
    );
    await atomicWrite(file, lines.join(""));
  });

export const appendApplied = (
  file: string,
  entry: UsdbAppliedEntry,
): Promise<void> => appendLine(file, entry);

/**
 * In the order applied. An undo is a second line with the same key and `at`
 * that carries `undoneAt`. Only a missing file is an empty log: other read
 * errors reject, so that the history never silently looks empty.
 */
export const loadApplied = (file: string): Promise<UsdbAppliedEntry[]> =>
  serializeFile(file, async () => {
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if (errnoCode(error) === "ENOENT") return [];
      throw error;
    }
    const entries = new Map<string, UsdbAppliedEntry>();
    for (const entry of parseLines<UsdbAppliedEntry>(
      text,
      (e) =>
        typeof e.key === "string" &&
        typeof e.at === "string" &&
        Array.isArray(e.trashOpIds),
    )) {
      const id = JSON.stringify([entry.key, entry.at]);
      if (entry.undoneAt !== undefined || !entries.has(id))
        entries.set(id, entry);
    }
    return [...entries.values()];
  });

/** Never checked, failed, or checked more than 30 days ago. */
export const dueForCheck = (
  result: UsdbResult | undefined,
  now: Date,
): boolean => {
  if (result === undefined || result.outcome === "error") return true;
  const age = now.getTime() - Date.parse(result.checkedAt);
  // NaN (unreadable date) counts as due.
  return !(age <= RECHECK_AFTER_MS);
};
