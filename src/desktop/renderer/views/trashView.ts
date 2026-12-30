// Pure helpers of the trash view: rows, totals, selection, byte sizes.
import type { TrashOp } from "../../../core/library/trash.ts";
import type { TrashRootList } from "../../shared/ipcContract.ts";

/** One trash operation as a table row; `key` is unique across roots. */
export type TrashRow = {
  key: string;
  rootId: string;
  op: TrashOp;
  size: number;
};

/** A row's key: the root and the operation id. */
export const trashRowKey = (rootId: string, opId: string): string =>
  `${rootId}\n${opId}`;

/** All roots' operations in one list, newest first. */
export const toTrashRows = (lists: TrashRootList[]): TrashRow[] =>
  lists
    .flatMap(({ rootId, ops }) =>
      ops.map((op) => ({
        key: trashRowKey(rootId, op.id),
        rootId,
        op,
        size: op.items.reduce((sum, item) => sum + item.size, 0),
      })),
    )
    .sort((a, b) => b.op.at.localeCompare(a.op.at));

export const totalSize = (rows: readonly TrashRow[]): number =>
  rows.reduce((sum, row) => sum + row.size, 0);

export const fileNames = (op: TrashOp): string[] =>
  op.items.map((item) => item.from.slice(item.from.lastIndexOf("/") + 1));

/** "Select all": everything, or nothing when everything is already selected. */
export const toggleAll = (
  rows: readonly TrashRow[],
  selected: ReadonlySet<string>,
): Set<string> =>
  rows.every((row) => selected.has(row.key))
    ? new Set()
    : new Set(rows.map((row) => row.key));

/** The rows per root (the IPC calls take one root each). */
export const rowsByRoot = (rows: readonly TrashRow[]): Map<string, TrashRow[]> => {
  const groups = new Map<string, TrashRow[]>();
  for (const row of rows)
    groups.set(row.rootId, [...(groups.get(row.rootId) ?? []), row]);
  return groups;
};

/** The date of one operation; trash.json is a file, so it may be garbage. */
export const trashDateText = (at: string, locale: string): string => {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
};

const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;

export const formatBytes = (bytes: number, locale: string): string => {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: UNITS[unit],
    maximumFractionDigits: 1,
  }).format(value);
};
