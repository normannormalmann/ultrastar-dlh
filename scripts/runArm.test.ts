import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { liesAlle, parseNichtSchlechter } from "./compare-runs.ts";
import { gueltigerLaufName } from "./evaluate-pipeline.ts";
import {
  blockFile,
  blockOffsets,
  compareArgs,
  evaluateArgs,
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

describe("evaluateArgs", () => {
  test("hands the run's name to the evaluation, which keeps its files by it", () => {
    expect(
      evaluateArgs({
        corpus: "scripts/songcheck-corpus.json",
        run: "global",
        out: blockFile("global", 20),
        offset: 20,
        limit: 10,
      }),
    ).toEqual([
      "run",
      "scripts/evaluate-pipeline.ts",
      "scripts/songcheck-corpus.json",
      "--out",
      join("scripts", "global-20-ergebnis.json"),
      "--run",
      "global",
      "--offset",
      "20",
      "--limit",
      "10",
    ]);
  });
  test("passes an evaluation folder on only when one was given", () => {
    const args = evaluateArgs({
      corpus: "c.json",
      run: "basis4",
      out: "o.json",
      offset: 0,
      limit: 5,
      evalDir: "E:/eval",
    });
    expect(args.slice(args.indexOf("--eval-dir"), args.indexOf("--eval-dir") + 2)).toEqual([
      "--eval-dir",
      "E:/eval",
    ]);
    expect(args.slice(-4)).toEqual(["--offset", "0", "--limit", "5"]);
  });
  test("every name this script accepts is one the evaluation accepts as a run", () => {
    for (const name of ["basis3", "global_v2-a", "A", "0x"]) {
      expect(validRunName(name)).toBe(true);
      expect(gueltigerLaufName(name)).toBe(true);
    }
    expect(validRunName("_shared")).toBe(false);
  });
});

describe("compareArgs", () => {
  const base = {
    basisFiles: ["b0.json", "b10.json"],
    armFiles: ["a0.json", "a10.json"],
    primaer: "m.anteilUnter100ms",
    schwelle: "5",
    waechter: "anteilGepaart,notenzahlDifferenz",
    nichtSchlechter: [] as string[],
    alleReferenzen: false,
  };
  test("without the new options the comparison is called as before", () => {
    expect(compareArgs({ ...base, exclusion: "x.json" })).toEqual([
      "run",
      "scripts/compare-runs.ts",
      "--basis",
      "b0.json",
      "b10.json",
      "--arm",
      "a0.json",
      "a10.json",
      "--ausschluss",
      "x.json",
      "--primaer",
      "m.anteilUnter100ms",
      "--schwelle",
      "5",
      "--waechter",
      "anteilGepaart,notenzahlDifferenz",
    ]);
    expect(compareArgs(base)).not.toContain("--ausschluss");
  });
  test("passes the primary metric, every not-worse guard and the reference switch through", () => {
    const args = compareArgs({
      ...base,
      primaer: "singbar.singbarGesamt",
      schwelle: "3",
      nichtSchlechter: ["m.anteilUnter100ms:1", "singbar.wertbarAnteil:2"],
      alleReferenzen: true,
    });
    expect(args[args.indexOf("--primaer") + 1]).toBe("singbar.singbarGesamt");
    expect(args[args.indexOf("--schwelle") + 1]).toBe("3");
    expect(args).toContain("--alle-referenzen");
    // Read back the way compare-runs.ts reads its command line.
    expect(liesAlle(args, "--nicht-schlechter").map(parseNichtSchlechter)).toEqual([
      { metrik: "m.anteilUnter100ms", punkte: 1 },
      { metrik: "singbar.wertbarAnteil", punkte: 2 },
    ]);
    // The block files are still what --basis and --arm see, nothing else.
    expect(args.slice(args.indexOf("--basis") + 1, args.indexOf("--arm"))).toEqual(["b0.json", "b10.json"]);
    expect(args.slice(args.indexOf("--arm") + 1, args.indexOf("--primaer"))).toEqual(["a0.json", "a10.json"]);
  });
});
