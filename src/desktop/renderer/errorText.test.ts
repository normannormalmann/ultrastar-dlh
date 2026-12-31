import { expect, test } from "bun:test";
import { CodedError } from "../shared/appErrors.ts";
import { codeText, thrownErrorText } from "./errorText.ts";
import { de } from "./i18n/de.ts";
import { en } from "./i18n/en.ts";

test("the USDB pause says how many minutes to wait", () => {
  expect(codeText(de, "usdbPause|3")).toBe(
    "USDB bittet um eine Pause. Bitte in 3 Minuten noch einmal versuchen.",
  );
  expect(codeText(de, "usdbPause|1")).toBe(
    "USDB bittet um eine Pause. Bitte in einer Minute noch einmal versuchen.",
  );
  expect(thrownErrorText(en, new CodedError("usdbPause", "2"))).toBe(
    "USDB asks for a break. Please try again in 2 minutes.",
  );
});

test("other codes with a detail keep the plain text", () => {
  expect(codeText(de, "usdbSongFailed")).toBe(de.errors.code.usdbSongFailed);
  expect(codeText(de, "unknownCode")).toBe("unknownCode");
});

test("a stored download error with a code is worded, a plain one kept", () => {
  expect(thrownErrorText(de, "US_ERR:jsRuntimeMissing")).toBe(
    de.errors.code.jsRuntimeMissing,
  );
  expect(thrownErrorText(de, "Video unavailable")).toBe("Video unavailable");
});
