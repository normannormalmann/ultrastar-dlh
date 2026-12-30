// src/core/library/usdbKeys.ts
// Result keys and the applied-log reading the renderer needs too. Node-free
// on purpose (type imports only), so main and renderer share one spelling.
import type { UsdbAppliedEntry } from "./usdbStore.ts";

/** `${rootId}/${relDir}#${apiId}`, lower-case, relDir with "/". */
export type UsdbResultKey = string;

export const resultKey = (
  rootId: string,
  relDir: string,
  apiId: number,
): UsdbResultKey =>
  `${rootId}/${relDir.replaceAll("\\", "/")}#${apiId}`.toLowerCase();

/**
 * The latest applied-log entry per song that is not undone, in the order
 * the songs first appear in the log: what an undo can still take back.
 */
export const openAppliedEntries = (
  log: readonly UsdbAppliedEntry[],
): UsdbAppliedEntry[] => {
  const last = new Map<UsdbResultKey, UsdbAppliedEntry>();
  for (const entry of log) last.set(entry.key, entry);
  return [...last.values()].filter((entry) => entry.undoneAt === undefined);
};
