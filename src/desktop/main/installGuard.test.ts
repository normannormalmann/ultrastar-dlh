import { expect, test } from "bun:test";
import { installBlocker } from "./installGuard.ts";

test("the AI environment install is allowed when nothing uses the sidecar", () => {
  expect(installBlocker({ vocalAnalysis: false, stems: false })).toBeNull();
});

test("a running vocal analysis refuses the install", () => {
  expect(installBlocker({ vocalAnalysis: true, stems: false })).toBe(
    "vocalAnalysisBusy",
  );
});

test("an active stem run refuses the install", () => {
  expect(installBlocker({ vocalAnalysis: false, stems: true })).toBe(
    "stemsBusy",
  );
});
