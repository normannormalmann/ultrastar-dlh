// Pure helpers of the trash view: rows, totals, selection, byte sizes.
import type { TrashOp } from "../../../core/library/trash.ts";
import { errorCodeOf } from "../../shared/appErrors.ts";
import type { TrashRootList } from "../../shared/ipcContract.ts";
import type { Katalog } from "../i18n/index.tsx";

/** One trash operation as a table row; `key` is unique across roots. */
export type TrashRow = {
  key: string;
  rootId: string;
  op: TrashOp;
  size: number;
};

/** All roots' operations in one list, newest first. */
export const toTrashRows = (lists: TrashRootList[]): TrashRow[] =>
  lists
    .flatMap(({ rootId, ops }) =>
      ops.map((op) => ({
        key: `${rootId}\n${op.id}`,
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

/** The rows' operation ids, per root (the IPC calls take one root each). */
export const idsByRoot = (rows: readonly TrashRow[]): Map<string, TrashRow[]> => {
  const groups = new Map<string, TrashRow[]>();
  for (const row of rows)
    groups.set(row.rootId, [...(groups.get(row.rootId) ?? []), row]);
  return groups;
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

/** trash:restore reports a bare code; anything unknown is shown as it came. */
export const restoreErrorText = (code: string, t: Katalog): string =>
  Object.hasOwn(t.errors.code, code)
    ? t.errors.code[code as keyof Katalog["errors"]["code"]]
    : code;

/**
 * Error code of a failed trash call. A raw OS error (not coded by core) is
 * recognised by its errno.
 */
export const trashErrorCode = (error: unknown) => {
  const code = errorCodeOf(error);
  if (code) return code;
  const message = error instanceof Error ? error.message : String(error);
  if (/\bEACCES\b/.test(message)) return "trashAccessDenied";
  return /\b(EBUSY|EPERM)\b/.test(message) ? "fileLocked" : null;
};
