import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  blockFile,
  blockOffsets,
  parseEnvPairs,
  validRunName,
} from "./runArm.ts";

describe("blockOffsets", () => {
  test("covers every song once, the last block may be short", () => {
    expect(blockOffsets(50, 10)).toEqual([0, 10, 20, 30, 40]);
    expect(blockOffsets(44, 10)).toEqual([0, 10, 20, 30, 40]);
    expect(blockOffsets(7, 10)).toEqual([0]);
    expect(blockOffsets(0, 10)).toEqual([]);
  });
  test("refuses a block size that would never end or skip songs", () => {
    expect(() => blockOffsets(10, 0)).toThrow();
    expect(() => blockOffsets(10, -5)).toThrow();
    expect(() => blockOffsets(10, 2.5)).toThrow();
  });
});

describe("parseEnvPairs", () => {
  test("splits at the first equals sign only", () => {
    expect(parseEnvPairs(["USC_ALIGNER=wav2vec2-global", "A=b=c"])).toEqual({
      USC_ALIGNER: "wav2vec2-global",
      A: "b=c",
    });
  });
  test("an empty value is allowed, a missing name is not", () => {
    expect(parseEnvPairs(["A="])).toEqual({ A: "" });
    expect(() => parseEnvPairs(["=x"])).toThrow();
    expect(() => parseEnvPairs(["novalue"])).toThrow();
  });
});

describe("result files", () => {
  test("carry the suffix the repository ignores", () => {
    expect(blockFile("global", 20)).toBe(
      join("scripts", "global-20-ergebnis.json"),
    );
  });
  test("a run name cannot leave the scripts folder", () => {
    expect(validRunName("basis3")).toBe(true);
    expect(validRunName("global_v2-a")).toBe(true);
    expect(validRunName("../x")).toBe(false);
    expect(validRunName("a/b")).toBe(false);
    expect(validRunName("")).toBe(false);
  });
});
