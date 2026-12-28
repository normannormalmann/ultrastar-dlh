import { Effect } from "effect";
import {
  entryDir,
  type LibraryRoot,
  newRootId,
  rootForPath,
  validateNewRoot,
} from "../../core/library/libraryRoots.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import type { AppConfig } from "../../core/storage/config.ts";
import {
  type DownloadedEntry,
  loadDownloadedEntries,
  updateDownloadedEntries,
} from "../../core/storage/downloaded.ts";
import { CodedError } from "../shared/appErrors.ts";
import type { LibraryRootInfo } from "../shared/ipcContract.ts";
import { onlineRootIds } from "./libraryLoad.ts";

/** What the root handlers need of main's state (no electron import here). */
export type LibraryRootsState = {
  readonly roots: LibraryRoot[];
  readonly downloaded: ResolvedEntry[];
  saveConfigAndApply(
    change: (current: AppConfig | null) => AppConfig,
    options: { beforeLoad?: () => Promise<void>; reload: boolean },
  ): Promise<unknown>;
};

/** Reachability is checked live (a drive may just have been plugged in). */
export const listRoots = async (
  state: LibraryRootsState,
): Promise<LibraryRootInfo[]> => {
  const roots = state.roots;
  const online = await onlineRootIds(roots);
  const counts = new Map<string, number>();
  for (const entry of state.downloaded)
    if (entry.rootId !== undefined)
      counts.set(entry.rootId, (counts.get(entry.rootId) ?? 0) + 1);
  return roots.map((root) => ({
    ...root,
    online: online.has(root.id),
    songCount: counts.get(root.id) ?? 0,
  }));
};

const assertAddable = (others: LibraryRoot[], path: string): void => {
  const verdict = validateNewRoot(others, path);
  if (verdict !== "ok") throw new CodedError(verdict);
};

const rootById = (roots: LibraryRoot[], id: string): LibraryRoot => {
  const root = roots.find((r) => r.id === id);
  if (!root) throw new Error("Unknown library folder");
  return root;
};

/**
 * The config with a new root list and download target. downloadDir is set in
 * the same save: normalizeLibraryConfig lets it win over the list, so an old
 * value would come back as an extra root.
 */
const withRoots = (
  current: AppConfig | null,
  libraryRoots: LibraryRoot[],
  target: LibraryRoot,
): AppConfig => ({
  ...(current ?? { browser: "edge" }),
  libraryRoots,
  downloadRootId: target.id,
  downloadDir: target.path,
});

/**
 * Applies `change` to downloaded.json and writes only when it altered an
 * entry, so the migration's one-time backup still sees the file as it was.
 * `change` returns the entry itself when there is nothing to do.
 */
const rewriteEntries = async (
  change: (entry: DownloadedEntry) => DownloadedEntry,
): Promise<void> => {
  const stored = await Effect.runPromise(loadDownloadedEntries);
  if (stored.every((entry) => change(entry) === entry)) return;
  await Effect.runPromise(
    updateDownloadedEntries((entries) => entries.map(change)),
  );
};

/**
 * Entries of a folder that was removed earlier point at a root id that no
 * longer exists. Those lying in the added folder move to it.
 */
const reattachEntries = async (
  root: LibraryRoot,
  roots: LibraryRoot[],
): Promise<void> => {
  const known = new Set(roots.map((r) => r.id));
  await rewriteEntries((entry) => {
    if (entry.rootId === undefined || known.has(entry.rootId)) return entry;
    const inside = rootForPath([root], entry.songDir);
    return inside
      ? { ...entry, rootId: root.id, relDir: inside.relDir }
      : entry;
  });
};

export const addRoot = async (
  state: LibraryRootsState,
  path: string,
): Promise<void> => {
  const added: LibraryRoot = { id: newRootId(), path };
  let roots: LibraryRoot[] = [];
  await state.saveConfigAndApply(
    (current) => {
      const existing = current?.libraryRoots ?? [];
      assertAddable(existing, path);
      roots = [...existing, added];
      const target =
        existing.find((r) => r.id === current?.downloadRootId) ??
        existing[0] ??
        added;
      return withRoots(current, roots, target);
    },
    { reload: true, beforeLoad: () => reattachEntries(added, roots) },
  );
};

/** For a changed drive letter: the id stays, so the entries stay attached. */
export const setRootPath = async (
  state: LibraryRootsState,
  id: string,
  path: string,
): Promise<void> => {
  const moved: LibraryRoot = { id, path };
  await state.saveConfigAndApply(
    (current) => {
      const existing = current?.libraryRoots ?? [];
      rootById(existing, id);
      assertAddable(
        existing.filter((r) => r.id !== id),
        path,
      );
      const roots = existing.map((r) => (r.id === id ? moved : r));
      return withRoots(
        current,
        roots,
        rootById(roots, current?.downloadRootId ?? id),
      );
    },
    {
      reload: true,
      // Genre lookup and repair find entries by their stored songDir.
      beforeLoad: () =>
        rewriteEntries((entry) => {
          if (entry.rootId !== id || entry.relDir === undefined) return entry;
          const songDir = entryDir(moved, entry.relDir);
          return songDir === entry.songDir ? entry : { ...entry, songDir };
        }),
    },
  );
};

export const setDownloadRoot = async (
  state: LibraryRootsState,
  id: string,
): Promise<void> => {
  await state.saveConfigAndApply(
    (current) => {
      const roots = current?.libraryRoots ?? [];
      return withRoots(current, roots, rootById(roots, id));
    },
    { reload: true },
  );
};

/**
 * Takes the folder off the list. Files and entries stay; the entries count as
 * missing until the folder is added again.
 */
export const removeRoot = async (
  state: LibraryRootsState,
  id: string,
): Promise<void> => {
  await state.saveConfigAndApply(
    (current) => {
      const existing = current?.libraryRoots ?? [];
      rootById(existing, id);
      const roots = existing.filter((r) => r.id !== id);
      const target =
        roots.find((r) => r.id === current?.downloadRootId) ?? roots[0];
      if (!target) throw new CodedError("lastRoot");
      return withRoots(current, roots, target);
    },
    { reload: true },
  );
};
