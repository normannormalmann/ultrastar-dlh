import { appendFile, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { Effect } from "effect";
import {
  type LibraryRoot,
  normalizeLibraryConfig,
} from "../../core/library/libraryRoots.ts";
import {
  type MigrateFs,
  type MigrationReport,
  migrateEntries,
  nodeMigrateFs,
  type ResolvedEntry,
  resolveEntries,
} from "../../core/library/migrateEntries.ts";
import { type AppConfig, saveConfig } from "../../core/storage/config.ts";
import {
  backupDownloadedOnce,
  type DownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
} from "../../core/storage/downloaded.ts";

export type LibraryLoadOptions = {
  /** Folder for library-migration-<date>.log (userData/logs in the app). */
  logDir: string;
  onProgress?: (progress: { current: number; total: number }) => void;
  /** Whether a root folder is reachable; default: it is a directory. */
  isOnline?: (path: string) => Promise<boolean>;
  migrateFs?: MigrateFs;
  now?: () => Date;
};

export type LoadedLibrary = {
  /** Normalized config, already saved when normalizing changed it. */
  config: AppConfig | null;
  roots: LibraryRoot[];
  online: Set<string>;
  /** Every stored entry, resolved against the roots. */
  entries: ResolvedEntry[];
  /** Null when no entry lacked a root, so no migration ran. */
  migration: { report: MigrationReport; wrote: boolean } | null;
};

const isDirectory = (path: string): Promise<boolean> =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

export const onlineRootIds = async (
  roots: LibraryRoot[],
  isOnline: (path: string) => Promise<boolean> = isDirectory,
): Promise<Set<string>> => {
  const reachable = await Promise.all(
    roots.map((root) => isOnline(root.path).catch(() => false)),
  );
  return new Set(roots.filter((_, i) => reachable[i]).map((root) => root.id));
};

const pad = (n: number): string => String(n).padStart(2, "0");

/** Local calendar date, YYYY-MM-DD. */
const localDate = (date: Date): string =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

const writeMigrationLog = async (
  logDir: string,
  date: Date,
  lines: string[],
): Promise<void> => {
  await mkdir(logDir, { recursive: true });
  await appendFile(
    join(logDir, `library-migration-${localDate(date)}.log`),
    `${lines.join("\n")}\n\n`,
    "utf8",
  );
};

/**
 * Loads downloaded.json for main: normalizes the library config (saving it
 * when that changed something), finds the reachable roots, migrates entries
 * that have no root yet and resolves every entry against the roots.
 *
 * Data safety: downloaded.json is only written when the migration changed an
 * entry, and only after the one-time backup succeeded. A failing read, backup
 * or write rejects, and nothing in memory should then be replaced.
 */
export const loadLibrary = async (
  startConfig: AppConfig | null,
  options: LibraryLoadOptions,
): Promise<LoadedLibrary> => {
  const now = options.now ?? (() => new Date());
  let config = startConfig;
  if (config) {
    const normalized = normalizeLibraryConfig(config);
    if (normalized.changed)
      config = await Effect.runPromise(saveConfig(normalized.config));
  }
  const roots = config?.libraryRoots ?? [];
  const online = await onlineRootIds(roots, options.isOnline);
  let entries = await Effect.runPromise(loadDownloadedEntries);

  let migration: LoadedLibrary["migration"] = null;
  if (roots.length > 0 && entries.some((entry) => entry.rootId === undefined)) {
    const result = await Effect.runPromise(
      migrateEntries(
        entries,
        roots,
        online,
        options.migrateFs ?? nodeMigrateFs,
        (current, total) => options.onProgress?.({ current, total }),
      ),
    );
    const { report } = result;
    const changed = report.assigned + report.found > 0;
    let backupCreated = false;
    if (changed) {
      backupCreated = await Effect.runPromise(
        backupDownloadedOnce("before-1.9.0"),
      );
      // Merge the root fields onto the file as it is now, not the snapshot
      // read before the (long) migration: a writer that changed the file
      // meanwhile keeps its changes. Keyed by the songDir that was read.
      const migrated = new Map<string, DownloadedEntry>();
      entries.forEach((before, i) => {
        const after = result.entries[i];
        if (before.rootId === undefined && after?.rootId !== undefined)
          migrated.set(before.songDir, after);
      });
      entries = await Effect.runPromise(
        updateDownloadedEntries((live) =>
          live.map((entry) => {
            if (entry.rootId !== undefined) return entry;
            const after = migrated.get(entry.songDir);
            return after
              ? {
                  ...entry,
                  songDir: after.songDir,
                  rootId: after.rootId,
                  relDir: after.relDir,
                }
              : entry;
          }),
        ),
      );
    }
    migration = { report, wrote: changed };
    // A rerun over entries that stay notFound changes nothing: no log.
    if (changed || backupCreated)
      await writeMigrationLog(options.logDir, now(), [
        `${now().toISOString()} library migration`,
        ...roots.map(
          (root) =>
            `root ${root.id}: ${root.path} (${online.has(root.id) ? "online" : "offline"})`,
        ),
        `entries ${result.entries.length}: assigned ${report.assigned}, found ${report.found}, not found ${report.notFound}`,
        `downloaded.json ${changed ? "written" : "unchanged"}${backupCreated ? ", backup downloaded.json.before-1.9.0 created" : ""}`,
        ...(report.notFoundSamples.length > 0
          ? [
              "not found (first entries):",
              ...report.notFoundSamples.map((dir) => `  ${dir}`),
            ]
          : []),
      ]).catch((error) => console.error("Migration log failed:", error));
  }

  return {
    config,
    roots,
    online,
    entries: resolveEntries(entries, roots, online),
    migration,
  };
};
