// Read-only dry run of the one-time library migration (not part of the release).
//
//   bun scripts/migrationDryRun.ts <downloaded.json copy> <config.json copy>
//
// Works on copies only and imports no write function: nothing is changed in
// the data files or in the library folders.
import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { Effect } from "effect";
import { normalizeLibraryConfig } from "../src/core/library/libraryRoots.ts";
import { migrateEntries } from "../src/core/library/migrateEntries.ts";
import type { AppConfig } from "../src/core/storage/config.ts";
import type { DownloadedEntry } from "../src/core/storage/downloaded.ts";

const MAX_PRINTED_SAMPLES = 20;

const [downloadedArg, configArg] = process.argv.slice(2);
if (!downloadedArg || !configArg) {
  console.error(
    "Usage: bun scripts/migrationDryRun.ts <downloaded-copy> <config-copy>",
  );
  process.exit(2);
}

// Refuse the live files, so that only copies are ever read.
const localAppData = process.env.LOCALAPPDATA;
if (localAppData) {
  const live = `${resolve(localAppData, "ultrastar-cli").toLowerCase()}\\`;
  for (const arg of [downloadedArg, configArg])
    if (resolve(arg).toLowerCase().startsWith(live)) {
      console.error("Pass copies of the data files, not the originals.");
      process.exit(2);
    }
}

const readJson = async (path: string): Promise<unknown> =>
  JSON.parse(await readFile(path, "utf8"));

const entries = (await readJson(downloadedArg)) as DownloadedEntry[];
const { config } = normalizeLibraryConfig(
  (await readJson(configArg)) as AppConfig,
);
const roots = config.libraryRoots ?? [];

const online = new Set<string>();
for (const root of roots) {
  const isDirectory = await stat(root.path).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (isDirectory) online.add(root.id);
  console.log(`root ${root.path}: ${isDirectory ? "online" : "offline"}`);
}

const started = performance.now();
const result = await Effect.runPromise(
  migrateEntries(entries, roots, online),
);
const seconds = (performance.now() - started) / 1000;

const perFolder = new Map<string, number>();
for (const entry of result.entries) {
  if (entry.rootId === undefined || entry.relDir === undefined) continue;
  const key = `${entry.rootId}/${entry.relDir.toLowerCase()}`;
  perFolder.set(key, (perFolder.get(key) ?? 0) + 1);
}
const shared = [...perFolder.values()].filter((count) => count > 1);

const onJ = (entry: DownloadedEntry): boolean => /^j:/i.test(entry.songDir);
const jInput = entries.filter(onJ).length;
const jNotFound = result.entries.filter(
  (entry) => entry.rootId === undefined && onJ(entry),
).length;

const { assigned, found, notFound, notFoundSamples } = result.report;
console.log(`assigned: ${assigned}`);
console.log(`found: ${found}`);
console.log(`notFound: ${notFound}`);
console.log(`runtime: ${seconds.toFixed(1)} s`);
console.log(`input entries: ${entries.length}`);
console.log(`output entries: ${result.entries.length}`);
console.log(
  `entries sharing a folder: ${shared.reduce((sum, count) => sum + count, 0)} in ${shared.length} folders`,
);
console.log(`J: entries: ${jInput}, of them notFound: ${jNotFound}`);
console.log(
  `notFound samples (${Math.min(notFoundSamples.length, MAX_PRINTED_SAMPLES)}):`,
);
for (const sample of notFoundSamples.slice(0, MAX_PRINTED_SAMPLES))
  console.log(`  ${sample}`);
