// scripts/runArm.ts
// Runs one comparison from start to finish: the baseline and one arm over
// the reference corpus, block by block, and then the paired comparison.
//
//   bun run scripts/runArm.ts --arm global --env USC_ALIGNER=wav2vec2-global
//       [--basis basis3] [--corpus scripts/reference-corpus.json] [--block 10]
//       [--primaer anteilUnter100ms] [--schwelle 5]
//       [--waechter anteilGepaart,notenzahlDifferenz]
//       [--ausschluss scripts/ausschluss-corpus.json] [--limit 50]
//
// A block that already has its result file is skipped, so an interrupted
// run (a forced Windows restart costs hours otherwise) continues where it
// stopped: start the same command again. Delete a block's file to repeat it.
//
// The baseline runs with the current code and no overrides; `--env` values
// apply to the arm only. Both use the interpreter in PIPELINE_PYTHON (default:
// the app's environment) with this checkout's python-sidecar on PYTHONPATH -
// the copy installed in that environment is older than the checkout.
//
// The decision rule (primary metric, threshold, guards) is fixed by the
// arguments before the run, as compare-runs.ts wants it. The defaults are
// those of an arm that changes the alignment.
import { spawn } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { delimiter, join, resolve } from "node:path";

/** The offsets of the blocks that cover `total` songs. */
export const blockOffsets = (total: number, size: number): number[] => {
  if (!Number.isInteger(size) || size <= 0) throw new Error("Invalid block size");
  const offsets: number[] = [];
  for (let offset = 0; offset < total; offset += size) offsets.push(offset);
  return offsets;
};

/** "NAME=value" pairs as an environment; the value may contain "=". */
export const parseEnvPairs = (pairs: string[]): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const pair of pairs) {
    const at = pair.indexOf("=");
    if (at <= 0) throw new Error(`Not NAME=value: ${pair}`);
    env[pair.slice(0, at)] = pair.slice(at + 1);
  }
  return env;
};

/** Where a block of a run keeps its results (gitignored by its suffix). */
export const blockFile = (run: string, offset: number): string =>
  join("scripts", `${run}-${offset}-ergebnis.json`);

/** A run name becomes part of a file name: keep it to plain characters. */
export const validRunName = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name);

const values = (argv: string[], flag: string): string[] => {
  const found: string[] = [];
  for (let i = 0; i < argv.length; i++)
    if (argv[i] === flag && argv[i + 1] !== undefined)
      found.push(argv[i + 1] as string);
  return found;
};
const value = (argv: string[], flag: string, fallback: string): string =>
  values(argv, flag)[0] ?? fallback;

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false,
  );

const run = (
  args: string[],
  env: NodeJS.ProcessEnv,
  capture: boolean,
): Promise<{ code: number; stdout: string }> =>
  new Promise((done, fail) => {
    const child = spawn(process.execPath, args, {
      env,
      stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
    });
    let stdout = "";
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (text: string) => {
      stdout += text;
    });
    child.on("error", fail);
    child.on("close", (code) => done({ code: code ?? 1, stdout }));
  });

const main = async (): Promise<void> => {
  const argv = process.argv.slice(2);
  const arm = value(argv, "--arm", "");
  const basis = value(argv, "--basis", "basis3");
  if (!validRunName(arm) || !validRunName(basis) || arm === basis) {
    console.error(
      "Usage: bun run scripts/runArm.ts --arm <name> --env NAME=value [--env ...]\n" +
        "       [--basis basis3] [--corpus scripts/reference-corpus.json] [--block 10]\n" +
        "       [--primaer anteilUnter100ms] [--schwelle 5] [--limit <songs>]\n" +
        "       [--waechter anteilGepaart,notenzahlDifferenz] [--ausschluss <list.json>]",
    );
    process.exit(2);
  }
  const corpus = value(argv, "--corpus", "scripts/reference-corpus.json");
  const block = Number(value(argv, "--block", "10"));
  const armEnv = parseEnvPairs(values(argv, "--env"));
  if (Object.keys(armEnv).length === 0)
    throw new Error("An arm without --env is the baseline again.");

  const manifest = JSON.parse(await readFile(corpus, "utf8")) as {
    songs: unknown[];
  };
  const total = Math.min(
    manifest.songs.length,
    Number(value(argv, "--limit", String(manifest.songs.length))),
  );
  const offsets = blockOffsets(total, block);

  const python =
    process.env.PIPELINE_PYTHON ??
    join(
      process.env.APPDATA ?? "",
      "ultrastar",
      "python-env",
      "Scripts",
      "python.exe",
    );
  const pythonPath = [
    resolve("python-sidecar"),
    resolve(".exp-pydeps"),
    process.env.PYTHONPATH,
  ]
    .filter(Boolean)
    .join(delimiter);
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PIPELINE_PYTHON: python,
    PYTHONPATH: pythonPath,
    PYTHONDONTWRITEBYTECODE: "1",
  };
  // An override left in the shell would silently turn the baseline into an arm.
  for (const name of Object.keys(baseEnv))
    if (name.startsWith("USC_")) delete baseEnv[name];

  for (const [name, env] of [
    [basis, baseEnv],
    [arm, { ...baseEnv, ...armEnv }],
  ] as const) {
    for (const offset of offsets) {
      const out = blockFile(name, offset);
      if (await exists(out)) {
        console.error(`[${name}] block ${offset}: already there, skipped`);
        continue;
      }
      console.error(`[${name}] block ${offset} (${new Date().toISOString()})`);
      const { code } = await run(
        [
          "run",
          "scripts/evaluate-pipeline.ts",
          corpus,
          "--out",
          out,
          "--offset",
          String(offset),
          "--limit",
          String(Math.min(block, total - offset)),
        ],
        env,
        false,
      );
      if (!(await exists(out)))
        throw new Error(`[${name}] block ${offset} wrote no result (exit ${code})`);
    }
  }

  const exclusion = value(argv, "--ausschluss", "scripts/ausschluss-corpus.json");
  const report = await run(
    [
      "run",
      "scripts/compare-runs.ts",
      "--basis",
      ...offsets.map((o) => blockFile(basis, o)),
      "--arm",
      ...offsets.map((o) => blockFile(arm, o)),
      ...((await exists(exclusion)) ? ["--ausschluss", exclusion] : []),
      "--primaer",
      value(argv, "--primaer", "anteilUnter100ms"),
      "--schwelle",
      value(argv, "--schwelle", "5"),
      "--waechter",
      value(argv, "--waechter", "anteilGepaart,notenzahlDifferenz"),
    ],
    baseEnv,
    true,
  );
  const reportFile = join("scripts", `${arm}-bericht-ergebnis.txt`);
  await writeFile(reportFile, report.stdout, "utf8");
  process.stdout.write(report.stdout);
  console.error(`Report: ${reportFile}`);
  process.exit(report.code);
};

if (import.meta.main) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
