import { expect, test } from "bun:test";
import { compareVersions, newsVersionFor } from "./whatsNewVersions.ts";

test("compareVersions compares numerically", () => {
  expect(compareVersions("1.9.0", "1.10.0")).toBeLessThan(0);
  expect(compareVersions("1.10.0", "1.10.0")).toBe(0);
});

test("newsVersionFor picks the newest entry not newer than the app", () => {
  const versions = ["1.10.0", "1.12.0", "1.11.0"];
  expect(newsVersionFor("1.11.3", versions)).toBe("1.11.0");
  expect(newsVersionFor("1.12.0", versions)).toBe("1.12.0");
  expect(newsVersionFor("1.10.1", versions)).toBe("1.10.0");
});

test("newsVersionFor is null when every entry is newer than the app", () => {
  expect(newsVersionFor("1.9.4", ["1.10.0"])).toBeNull();
});
