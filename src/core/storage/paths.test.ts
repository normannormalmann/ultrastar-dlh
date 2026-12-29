import { expect, test } from "bun:test";
import { join } from "node:path";
import { isWithin } from "./paths.ts";

const root = join("lib", "root");

test("isWithin accepts names that merely start with two dots", () => {
  expect(isWithin(root, join(root, "...And You Will Know Us"))).toBe(true);
  expect(isWithin(root, join(root, "..Intro.mp3"), { strict: true })).toBe(true);
});

test("isWithin rejects the parent, siblings and other drives", () => {
  expect(isWithin(root, join(root, ".."))).toBe(false);
  expect(isWithin(root, join(root, "..", "other"))).toBe(false);
  expect(isWithin(root, join(root, "..", "root2"))).toBe(false);
});

test("isWithin counts the folder itself unless strict", () => {
  expect(isWithin(root, root)).toBe(true);
  expect(isWithin(root, root, { strict: true })).toBe(false);
});
