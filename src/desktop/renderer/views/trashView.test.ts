import { describe, expect, test } from "bun:test";
import type { TrashOp } from "../../../core/library/trash.ts";
import { codeText } from "../errorText.ts";
import { de } from "../i18n/de.ts";
import {
  fileNames,
  formatBytes,
  toggleAll,
  toTrashRows,
  trashDateText,
  totalSize,
} from "./trashView.ts";

const op = (id: string, at: string, sizes: number[] = [1]): TrashOp => ({
  id,
  at,
  reason: "usdbText",
  song: { artist: "A", title: "B", relDir: "A - B" },
  items: sizes.map((size, i) => ({
    from: `A - B/file${i}.mp3`,
    stored: `.dlh-papierkorb/${id}/file${i}.mp3`,
    size,
  })),
});

describe("toTrashRows", () => {
  test("flattens all roots, newest first, with unique keys and sizes", () => {
    const rows = toTrashRows([
      { rootId: "r1", ops: [op("x", "2026-01-01T00:00:00Z", [2, 3])] },
      { rootId: "r2", ops: [op("x", "2026-02-01T00:00:00Z")] },
    ]);
    expect(rows.map((r) => r.rootId)).toEqual(["r2", "r1"]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(2);
    expect(rows[1]?.size).toBe(5);
    expect(totalSize(rows)).toBe(6);
  });
});

test("fileNames strips the folders", () => {
  expect(fileNames(op("x", "", [1, 1]))).toEqual(["file0.mp3", "file1.mp3"]);
});

describe("toggleAll", () => {
  const rows = toTrashRows([
    { rootId: "r", ops: [op("a", "1"), op("b", "2")] },
  ]);

  test("selects every row when some are missing", () => {
    const next = toggleAll(rows, new Set([rows[0]?.key ?? ""]));
    expect(next.size).toBe(2);
  });

  test("clears when all are selected", () => {
    const next = toggleAll(rows, new Set(rows.map((r) => r.key)));
    expect(next.size).toBe(0);
  });
});

test("formatBytes picks a unit and follows the locale", () => {
  expect(formatBytes(0, "en-GB")).toMatch(/^0\sbyte$/);
  expect(formatBytes(1536, "en-GB")).toMatch(/^1\.5\skB$/);
  expect(formatBytes(5 * 1024 ** 2, "de-DE")).toMatch(/^5\sMB$/);
  expect(formatBytes(2.25 * 1024 ** 3, "de-DE")).toMatch(/^2,3\sGB$/);
});

test("codeText translates known restore codes and keeps the rest", () => {
  expect(codeText(de, "fileLocked")).toBe(de.errors.code.fileLocked);
  expect(codeText(de, "libraryRootOffline")).toBe(
    de.errors.code.libraryRootOffline,
  );
  expect(codeText(de, "toString")).toBe("toString");
  expect(codeText(de, "something odd")).toBe("something odd");
});

test("an invalid timestamp shows a dash, not 'Invalid Date'", () => {
  expect(trashDateText("not a date", "de-DE")).toBe("—");
  expect(trashDateText("", "en-GB")).toBe("—");
  expect(trashDateText("2026-12-29T12:00:00Z", "de-DE")).toContain("2026");
});
