import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { UsdbHttpError } from "../../core/api/usdb/httpError.ts";
import type { ParsedLyrics } from "../../core/api/usdb/lyrics.ts";
import type { YoutubeLink } from "../../core/api/usdb/youtube.ts";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import type {
  ApplyRequest,
  ApplyResult,
  RecoveredEntry,
} from "../../core/library/usdbApply.ts";
import {
  appendApplied,
  appendResult,
  loadApplied,
  loadResults,
  resultKey,
  type UsdbResult,
} from "../../core/library/usdbStore.ts";
import {
  remoteRevision,
  remoteTextOf,
  revisionOf,
  sourceSnapshot,
} from "../../core/library/usdbUpdates.ts";
import { errorCodeOf, errorDetailOf } from "../shared/appErrors.ts";
import { createUsdbUpdates, type UsdbUpdatesDeps } from "./usdbUpdates.ts";

const T0 = Date.parse("2026-12-29T10:00:00Z");
const DAY = 24 * 60 * 60 * 1000;

type Note = [type: string, beat: number, length: number, pitch: number, syllable: string];
const NOTES: Note[] = [
  [":", 0, 4, 5, "Oh"],
  [":", 4, 4, 7, " ba"],
  [":", 12, 2, 5, "by"],
  ["*", 16, 4, 9, " one"],
];

/** USDB headers of a song; the local file adds #MP3. */
const songHeaders = (o: { genre?: string; gap?: number; artist?: string } = {}) => ({
  ARTIST: o.artist ?? "Artist",
  TITLE: "Title",
  GENRE: o.genre ?? "Pop",
  BPM: "328",
  GAP: String(o.gap ?? 1000),
});

const lyricsOf = (notes: Note[] = NOTES): string =>
  `${notes.map(([t, b, l, p, s]) => `${t} ${b} ${l} ${p} ${s}`).join("\n")}\nE`;

const remoteOf = (
  o: Parameters<typeof songHeaders>[0] & { notes?: Note[]; lyrics?: string } = {},
): NonNullable<ParsedLyrics> => ({
  headers: songHeaders(o) as NonNullable<ParsedLyrics>["headers"],
  metadata: { artist: "Artist", title: "Title", year: null, languages: null },
  lyrics: o.lyrics ?? lyricsOf(o.notes),
});

const localText = (o: Parameters<typeof songHeaders>[0] & { notes?: Note[] } = {}) =>
  `${Object.entries(songHeaders(o))
    .map(([k, v]) => `#${k}:${v}`)
    .join("\n")}\n#MP3:video.mp4\n${lyricsOf(o.notes)}\n`;

const longer = NOTES.map((n, i): Note => (i === 2 ? [n[0], n[1], 3, n[3], n[4]] : n));

let dir: string;
let roots: Record<string, string>;
let clock: number;
let sleeps: number[];
let fetches: { apiId: number; at: number }[];
let applies: ApplyRequest[];
let events: { channel: string; payload: unknown }[];

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "usdb-updates-"));
  roots = { r1: join(dir, "lib1"), r2: join(dir, "lib2") };
  clock = T0;
  sleeps = [];
  fetches = [];
  applies = [];
  events = [];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const files = () => ({
  results: join(dir, "usdbUpdates.jsonl"),
  applied: join(dir, "usdbApplied.jsonl"),
  run: join(dir, "usdbRun.json"),
  runPosition: join(dir, "usdbRunPosition.json"),
});

/** The saved run position (usdbRunPosition.json). */
const savedPosition = async (): Promise<number> =>
  JSON.parse(await readFile(files().runPosition, "utf8")).position;

/** A library song on disk with its entry. */
const addSong = async (
  apiId: number,
  text = localText(),
  rootId = "r1",
): Promise<ResolvedEntry> => {
  const relDir = `Artist - Song ${apiId}`;
  const songDir = join(roots[rootId] as string, relDir);
  await mkdir(songDir, { recursive: true });
  await writeFile(join(songDir, "song.txt"), text);
  return {
    apiId,
    artist: "Artist",
    title: `Song ${apiId}`,
    dirName: relDir,
    songDir,
    downloadedAt: "2026-03-01T00:00:00Z",
    rootId,
    relDir,
  };
};

/**
 * Stores the USDB version the song came from (remoteOf() by default): a
 * metadata change USDB made since is then provably not a local edit.
 */
const withBase = async (e: ResolvedEntry, remote = remoteOf()): Promise<ResolvedEntry> => {
  await writeFile(join(e.songDir, "usdbSource.json"), JSON.stringify(sourceSnapshot(e.apiId, remote)));
  return e;
};

const keyOf = (e: ResolvedEntry) => resultKey(e.rootId!, e.relDir!, e.apiId);

const okApply = (overrides: Partial<ApplyResult> = {}) => async (req: ApplyRequest) => {
  applies.push(req);
  return {
    writtenRevision: `w${req.apiId}`,
    trashOpIds: [`op${req.apiId}`],
    baselineBefore: null,
    cleanupPending: false,
    ...overrides,
  };
};

const make = (
  entries: ResolvedEntry[],
  remotes: Map<number, ParsedLyrics | Error>,
  over: Partial<UsdbUpdatesDeps> = {},
) =>
  createUsdbUpdates({
    entries: () => entries,
    rootPath: (id) => (id === "r2" ? null : (roots[id] ?? null)),
    resolveDir: async (songDir) => songDir,
    cookie: () => "cookie",
    fetchLyrics: async (apiId) => {
      fetches.push({ apiId, at: clock });
      const r = remotes.get(apiId);
      if (r instanceof Error) throw r;
      return r ?? null;
    },
    fetchLinks: async (apiId) => {
      fetches.push({ apiId: -apiId, at: clock });
      return [];
    },
    apply: okApply(),
    files: files(),
    stemsRunning: () => false,
    editorOpen: () => false,
    onEntryChanged: () => {},
    broadcast: (channel, payload) => events.push({ channel, payload }),
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
    now: () => new Date(clock),
    ...over,
  });

const results = async () => [...(await loadResults(files().results)).values()];
const resultOf = async (e: ResolvedEntry) =>
  (await loadResults(files().results)).get(keyOf(e));

describe("usdbUpdates run", () => {
  test("two requests start at least 1000 ms apart", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    const u = make([a, b], new Map([[1, remoteOf()], [2, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
    expect(fetches[1]!.at - fetches[0]!.at).toBeGreaterThanOrEqual(1000);
  });

  test("429 waits 60 s, doubles the interval and retries the same song", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    let failures = 0;
    const u = make([a, b], new Map([[1, remoteOf()], [2, remoteOf()]]), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (apiId === 1 && failures < 2) {
          failures += 1;
          throw new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, null);
        }
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 1, 1, 2]);
    expect(sleeps).toContain(60_000);
    expect(fetches[1]!.at - fetches[0]!.at).toBeGreaterThanOrEqual(60_000);
    // Two 429s: 1 s -> 4 s; the successful retry halves it to 2 s.
    expect(fetches[3]!.at - fetches[2]!.at).toBe(2000);
    expect((await resultOf(a))?.outcome).toBe("resolved");
  });

  test("a 503 status field counts as rate limited too", async () => {
    const a = await addSong(1);
    let failed = false;
    const u = make([a], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (!failed) {
          failed = true;
          throw Object.assign(new Error("busy"), { status: 503 });
        }
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.length).toBe(2);
    expect(sleeps).toContain(60_000);
  });

  test("Retry-After sets the pause instead of the default minute", async () => {
    const a = await addSong(1);
    let failed = false;
    const u = make([a], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (!failed) {
          failed = true;
          throw new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, 120_000);
        }
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.length).toBe(2);
    expect(fetches[1]!.at - fetches[0]!.at).toBeGreaterThanOrEqual(120_000);
    expect(sleeps).not.toContain(60_000);
  });

  test("a message that merely mentions 429 is no rate limit", async () => {
    const a = await addSong(1);
    const u = make([a], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        throw new Error("Lyrics request failed: 429 Too Many Requests");
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.length).toBe(1);
    expect(sleeps).not.toContain(60_000);
  });

  test("browsing requests share the run's clock and its rate-limit pause", async () => {
    const a = await addSong(1);
    let failed = false;
    const u = make([a], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (!failed) {
          failed = true;
          throw new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, null);
        }
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    const lastRun = fetches.at(-1)!.at;
    const starts: number[] = [];
    await u.request(async () => starts.push(clock));
    await u.request(async () => starts.push(clock));
    expect(starts[0]! - lastRun).toBeGreaterThanOrEqual(1000);
    // The run's successful retry relaxed the doubled interval again.
    expect(starts[1]! - starts[0]!).toBe(1000);
  });

  test("an interactive request fails on 429 at once and sets the shared pause", async () => {
    const u = make([], new Map());
    let sends = 0;
    const limited = new UsdbHttpError("Search failed: 429 Too Many Requests", 429, 120_000);
    const first = await u
      .request(async () => {
        sends += 1;
        throw limited;
      })
      .catch((e: unknown) => e);
    expect(errorCodeOf(first)).toBe("usdbPause");
    expect(errorDetailOf(first)).toBe("2");
    expect(sends).toBe(1);
    const failedAt = clock;
    let next = 0;
    await u.request(async () => {
      next = clock;
    }).catch(() => {});
    expect(next).toBe(0);
    clock += 120_000;
    await u.request(async () => {
      next = clock;
    });
    expect(next - failedAt).toBeGreaterThanOrEqual(120_000);
  });

  test("an interactive request during a pause fails at once and says how long to wait", async () => {
    const u = make([], new Map());
    const limited = new UsdbHttpError("Search failed: 429 Too Many Requests", 429, 150_000);
    await u.request(async () => Promise.reject(limited)).catch(() => {});
    clock += 20_000;
    let sends = 0;
    const error = await u
      .request(async () => {
        sends += 1;
      })
      .catch((e: unknown) => e);
    expect(sends).toBe(0);
    expect(sleeps).toEqual([]);
    expect(errorCodeOf(error)).toBe("usdbPause");
    // 130 s left: rounded up to 3 minutes.
    expect(errorDetailOf(error)).toBe("3");
  });

  test("the doubled interval relaxes back to the base after successes", async () => {
    const u = make([], new Map());
    const busy = Object.assign(new Error("busy"), { status: 503 });
    for (let i = 0; i < 3; i++) {
      await u.request(async () => Promise.reject(busy)).catch(() => {});
      // Past the pause, so the next request goes out.
      clock += 60_000;
    }
    // Three 503s: 1 s -> 8 s; every success halves it, down to 1 s.
    const starts: number[] = [];
    for (let i = 0; i < 5; i++) await u.request(async () => starts.push(clock));
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
    expect(gaps).toEqual([4000, 2000, 1000, 1000]);
  });

  test("cancel keeps the position and a new start continues there", async () => {
    const songs = [await addSong(1), await addSong(2), await addSong(3)];
    let u: ReturnType<typeof make>;
    const remotes = new Map(songs.map((s) => [s.apiId, remoteOf()]));
    u = make(songs, remotes, {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (apiId === 2) u.cancel();
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
    expect(await savedPosition()).toBe(2);

    fetches = [];
    u = make(songs, remotes);
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([3]);
    // Finished: the state files are gone.
    await expect(readFile(files().run, "utf8")).rejects.toThrow();
    await expect(readFile(files().runPosition, "utf8")).rejects.toThrow();
  });

  test("list() tells where an interrupted run stopped, also after a restart", async () => {
    const songs = [await addSong(1), await addSong(2), await addSong(3)];
    const remotes = new Map(songs.map((s) => [s.apiId, remoteOf()]));
    let u: ReturnType<typeof make>;
    let whileRunning: unknown = "unset";
    u = make(songs, remotes, {
      fetchLyrics: async (apiId) => {
        if (apiId === 2) {
          whileRunning = (await u.list()).resumable;
          u.cancel();
        }
        return remoteOf();
      },
    });
    expect((await u.list()).resumable).toBeNull();
    await u.start({ scope: "all", autoApply: true, recheck: true });
    expect(whileRunning).toBeNull();
    const expected = { request: { scope: "all", recheck: true }, done: 2, total: 3 };
    expect((await u.list()).resumable).toEqual(expected as never);
    const restarted = make(songs, remotes);
    expect((await restarted.list()).resumable).toEqual(expected as never);
    await restarted.start({ scope: "all", autoApply: true, recheck: true });
    expect((await restarted.list()).resumable).toBeNull();
  });

  test("the key list is written once per run, the position after every song", async () => {
    const songs = [await addSong(1), await addSong(2), await addSong(3), await addSong(4)];
    let u: ReturnType<typeof make>;
    const positions: number[] = [];
    u = make(songs, new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (apiId === 1) {
          // Marks the run file: a rewrite after any song would drop this.
          const saved = JSON.parse(await readFile(files().run, "utf8"));
          await writeFile(files().run, JSON.stringify({ ...saved, marker: true }));
        } else positions.push(await savedPosition());
        if (apiId === 3) u.cancel();
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(positions).toEqual([1, 2]);
    const saved = JSON.parse(await readFile(files().run, "utf8"));
    expect(saved.marker).toBe(true);
    expect(saved.keys).toEqual(songs.map(keyOf));
    expect(saved.position).toBeUndefined();
    expect(await savedPosition()).toBe(3);
  });

  test("a broken position file resumes the same run from its first song", async () => {
    const songs = [await addSong(1), await addSong(2), await addSong(3)];
    const remotes = new Map(songs.map((s) => [s.apiId, remoteOf()]));
    let u: ReturnType<typeof make>;
    u = make(songs, remotes, {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (apiId === 2) u.cancel();
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    await writeFile(files().runPosition, "{not json");
    fetches = [];
    // Song 3 was never checked; checking 1 and 2 again is the safe side.
    await make(songs, remotes).start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3]);
  });

  test("a position left by another run is not applied to a new key list", async () => {
    const songs = [await addSong(1), await addSong(2)];
    await writeFile(
      files().runPosition,
      JSON.stringify({ id: "older-run", position: 2 }),
    );
    const u = make(songs, new Map(songs.map((s) => [s.apiId, remoteOf()])));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
  });

  test("a different scope starts a fresh run", async () => {
    const songs = [await addSong(1), await addSong(2)];
    await writeFile(
      files().run,
      JSON.stringify({ scope: "all", recheck: false, keys: songs.map(keyOf), position: 1 }),
    );
    const u = make(songs, new Map(songs.map((s) => [s.apiId, remoteOf()])));
    await u.start({ scope: [songs[0]!.songDir], autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1]);
  });

  test("a broken run file means a fresh run", async () => {
    const songs = [await addSong(1), await addSong(2)];
    await writeFile(files().run, "{not json");
    const u = make(songs, new Map(songs.map((s) => [s.apiId, remoteOf()])));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
  });

  test("identical stores the baseline and resolves", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect((await resultOf(a))?.outcome).toBe("resolved");
    const base = JSON.parse(await readFile(join(a.songDir, "usdbSource.json"), "utf8"));
    expect(base.apiId).toBe(1);
    expect(applies).toEqual([]);
  });

  test("auto apply logs the update and resolves the song", async () => {
    const a = await withBase(await addSong(1));
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies.length).toBe(1);
    expect(applies[0]!.media).toBeUndefined();
    const log = await loadApplied(files().applied);
    expect(log).toMatchObject([{ key: keyOf(a), auto: true, category: "metadataOnly", writtenRevision: "w1" }]);
    expect((await resultOf(a))?.outcome).toBe("resolved");
    expect((await u.list()).rows).toEqual([]);
    const last = events.filter((e) => e.channel === "event:usdbUpdatesProgress").at(-2);
    expect(last?.payload).toMatchObject({ autoApplied: 1, done: 1, total: 1 });
  });

  test("a song file by any name is read, applied and logged under that name (#56)", async () => {
    const a = await withBase(await addSong(1));
    const b = await addSong(2);
    const named = "Artist - Song.txt";
    for (const e of [a, b])
      await rename(join(e.songDir, "song.txt"), join(e.songDir, named));
    const u = make([a, b], new Map([[1, remoteOf({ genre: "Rock" })], [2, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies.map((r) => r.songFile)).toEqual([named]);
    expect(await loadApplied(files().applied)).toMatchObject([{ key: keyOf(a), songFile: named }]);
    expect((await resultOf(a))?.outcome).toBe("resolved");
    // Identical: the baseline is written for the named file.
    expect((await resultOf(b))?.outcome).toBe("resolved");
    expect(JSON.parse(await readFile(join(b.songDir, "usdbSource.json"), "utf8")).apiId).toBe(2);
  });

  test("an applied song.txt is logged with its name (#56)", async () => {
    const a = await withBase(await addSong(1));
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies[0]!.songFile).toBe("song.txt");
    const [logged] = await loadApplied(files().applied);
    expect(logged?.songFile).toBe("song.txt");
  });

  test("a folder with two song files is unavailable (#56)", async () => {
    const a = await addSong(1);
    await rename(join(a.songDir, "song.txt"), join(a.songDir, "One.txt"));
    await writeFile(join(a.songDir, "Two.txt"), localText());
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect((await resultOf(a))?.errorCode).toBe("usdbSongUnavailable");
  });

  test("autoApply false leaves unambiguous songs classified", async () => {
    const a = await withBase(await addSong(1));
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: false });
    expect(applies).toEqual([]);
    const { rows } = await u.list();
    expect(rows).toMatchObject([
      { key: keyOf(a), outcome: "classified", category: "metadataOnly", unambiguous: true, songDir: a.songDir },
    ]);
  });

  test("an open editor blocks the auto apply", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]), {
      editorOpen: (d) => d === a.songDir,
    });
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect((await resultOf(a))?.outcome).toBe("classified");
    const r = await u.apply([keyOf(a)]);
    expect(r.failed).toEqual([{ key: keyOf(a), code: "editorOpen" }]);
    expect(applies).toEqual([]);
  });

  test("an unreadable USDB text is an error result", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf({ lyrics: "garbage here\nE" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(await resultOf(a)).toMatchObject({ outcome: "error", errorCode: "usdbRemoteUnreadable" });
  });

  test("5 x not found and a missing probe end the run with usdbLoginRequired", async () => {
    const songs = [];
    for (let i = 1; i <= 7; i++) songs.push(await addSong(i));
    // A song checked before: the probe.
    await appendResult(files().results, {
      key: "r1/probe#99",
      rootId: "r1",
      relDir: "probe",
      apiId: 99,
      artist: "P",
      title: "P",
      checkedAt: new Date(T0 - DAY).toISOString(),
      outcome: "resolved",
    });
    const u = make(songs, new Map());
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5, 99]);
    const error = events.find((e) => e.channel === "event:error");
    expect(error?.payload).toMatchObject({ code: "usdbLoginRequired" });
    expect(events.at(-2)).toEqual({ channel: "event:usdbUpdatesProgress", payload: null });
    // Errors are not checked: the run resumes at the first of them.
    expect(await savedPosition()).toBe(0);
    expect((await resultOf(songs[0]!))?.outcome).toBe("error");

    fetches = [];
    const remotes = new Map(songs.map((s) => [s.apiId, remoteOf()]));
    await make(songs, remotes).start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  test("5 x not found without any probe song also means a lost login", async () => {
    const songs = [];
    for (let i = 1; i <= 7; i++) songs.push(await addSong(i));
    const u = make(songs, new Map());
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5]);
    const error = events.find((e) => e.channel === "event:error");
    expect(error?.payload).toMatchObject({ code: "usdbLoginRequired" });
    expect(await savedPosition()).toBe(0);
  });

  test("a song fetched in this run becomes the probe", async () => {
    const songs = [];
    for (let i = 1; i <= 7; i++) songs.push(await addSong(i));
    // Song 1 exists at first and is gone by the time it serves as probe.
    let probeGone = false;
    const u = make(songs, new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (apiId === 1 && !probeGone) {
          probeGone = true;
          return remoteOf();
        }
        return null;
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5, 6, 1]);
    expect(await savedPosition()).toBe(1);
  });

  test("a song folder outside its library root is skipped", async () => {
    const a = await addSong(1);
    const outside = join(dir, "elsewhere", "Artist - Song 2");
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, "song.txt"), localText());
    const stray: ResolvedEntry = { ...a, apiId: 2, songDir: outside, relDir: "Artist - Song 2" };
    const u = make([a, stray], new Map([[1, remoteOf()], [2, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1]);
    expect(applies).toEqual([]);
    const last = events.filter((e) => e.channel === "event:usdbUpdatesProgress").at(-2);
    expect(last?.payload).toMatchObject({ skipped: 1 });
    const r = await u.apply([keyOf(stray)]);
    expect(r.failed).toEqual([{ key: keyOf(stray), code: "usdbSongUnavailable" }]);
  });

  test("a new run starts with the normal interval after a 429", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    let failed = false;
    const u = make([a, b], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (!failed) {
          failed = true;
          throw new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, null);
        }
        return remoteOf();
      },
    });
    await u.start({ scope: "all", autoApply: true });
    fetches = [];
    await u.start({ scope: "all", autoApply: true, recheck: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
    expect(fetches[1]!.at - fetches[0]!.at).toBe(1000);
  });

  test("a found probe lets the run go on", async () => {
    const songs = [];
    for (let i = 1; i <= 6; i++) songs.push(await addSong(i));
    await appendResult(files().results, {
      key: "r1/probe#99",
      rootId: "r1",
      relDir: "probe",
      apiId: 99,
      artist: "P",
      title: "P",
      checkedAt: new Date(T0 - DAY).toISOString(),
      outcome: "classified",
    });
    const u = make(songs, new Map([[99, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5, 99, 6]);
    expect(events.some((e) => e.channel === "event:error")).toBe(false);
  });

  test("the 30-day rule skips recent results; recheck does not", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    await appendResult(files().results, {
      key: keyOf(a),
      rootId: "r1",
      relDir: a.relDir!,
      apiId: 1,
      artist: "A",
      title: "A",
      checkedAt: new Date(T0 - 10 * DAY).toISOString(),
      outcome: "resolved",
    });
    await appendResult(files().results, {
      key: keyOf(b),
      rootId: "r1",
      relDir: b.relDir!,
      apiId: 2,
      artist: "B",
      title: "B",
      checkedAt: new Date(T0 - 10 * DAY).toISOString(),
      outcome: "error",
      errorCode: "usdbNoSong",
    });
    const remotes = new Map([[1, remoteOf()], [2, remoteOf()]]);
    await make([a, b], remotes).start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([2]);

    fetches = [];
    await make([a, b], remotes).start({ scope: "all", autoApply: true, recheck: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2]);
  });

  test("an offline library folder is skipped and keeps its old result", async () => {
    const a = await addSong(1);
    const off = await addSong(2, localText(), "r2");
    const old: UsdbResult = {
      key: keyOf(off),
      rootId: "r2",
      relDir: off.relDir!,
      apiId: 2,
      artist: "O",
      title: "O",
      checkedAt: new Date(T0 - 40 * DAY).toISOString(),
      outcome: "classified",
      category: "timing",
    };
    await appendResult(files().results, old);
    const noRoot = { ...(await addSong(3)), rootId: undefined, relDir: undefined };
    const u = make([a, off, noRoot], new Map([[1, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1]);
    expect(await resultOf(off)).toEqual(old);
    const last = events.filter((e) => e.channel === "event:usdbUpdatesProgress").at(-2);
    expect(last?.payload).toMatchObject({ skipped: 2 });
  });

  test("null progress after a failed run", async () => {
    const a = await addSong(1);
    // Appending to a directory fails.
    await mkdir(join(dir, "blocked"));
    const u = make([a], new Map([[1, remoteOf()]]), {
      files: { ...files(), results: join(dir, "blocked") },
    });
    await expect(u.start({ scope: "all", autoApply: true })).rejects.toThrow();
    const progress = events.filter((e) => e.channel === "event:usdbUpdatesProgress");
    expect(progress.at(-1)?.payload).toBeNull();
    expect(u.isRunning()).toBe(false);
  });

  /** A link at `path` to `target`: a file symlink where allowed, else a junction to a folder. */
  const linkOut = async (path: string, target: string): Promise<"file" | "junction"> => {
    try {
      await symlink(target, path, "file");
      return "file";
    } catch {
      const outsideDir = `${target}.dir`;
      await mkdir(outsideDir, { recursive: true });
      await writeFile(join(outsideDir, "song.txt"), localText());
      await symlink(outsideDir, path, "junction");
      return "junction";
    }
  };

  test("a song.txt that links out of the folder is never read", async () => {
    const a = await addSong(1);
    const outside = join(dir, "outside.txt");
    await writeFile(outside, localText({ genre: "Secret" }));
    await rm(join(a.songDir, "song.txt"));
    await linkOut(join(a.songDir, "song.txt"), outside);
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect(await resultOf(a)).toMatchObject({ outcome: "error", errorCode: "usdbSongUnavailable" });
    const detail = await u.detail(keyOf(a)).catch((e) => e);
    expect(errorCodeOf(detail)).toBe("usdbSongUnavailable");
    expect(await readFile(outside, "utf8")).toContain("Secret");
  });

  test("a usdbSource.json that links out of the folder blocks the song", async () => {
    const a = await addSong(1);
    const outside = join(dir, "outsideSource.json");
    await writeFile(outside, "keep");
    await linkOut(join(a.songDir, "usdbSource.json"), outside);
    const u = make([a], new Map([[1, remoteOf()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(await resultOf(a)).toMatchObject({ outcome: "error", errorCode: "usdbSongUnavailable" });
    expect(await readFile(outside, "utf8")).toBe("keep");
  });

  test("start is refused while stems are separated", async () => {
    const u = make([], new Map(), { stemsRunning: () => true });
    const error = await u.start({ scope: "all", autoApply: true }).catch((e) => e);
    expect(errorCodeOf(error)).toBe("stemsRunning");
  });
});

describe("usdbUpdates manual actions", () => {
  /** Checks once without auto apply, so the song has a stored result. */
  const checked = async (
    remote: NonNullable<ParsedLyrics>,
    over: Partial<UsdbUpdatesDeps> = {},
    text = localText(),
  ) => {
    const a = await addSong(1, text);
    const remotes = new Map<number, ParsedLyrics>([[1, remote]]);
    const u = make([a], remotes, over);
    await u.start({ scope: "all", autoApply: false });
    applies = [];
    fetches = [];
    return { a, u, remotes };
  };

  test("a manual batch counts as busy until it has ended", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { a, u } = await checked(remoteOf({ genre: "Rock" }), {
      apply: async (req) => {
        await gate;
        return okApply()(req);
      },
    });
    expect(u.isBusy()).toBe(false);
    const pending = u.apply([keyOf(a)]);
    expect(u.isBusy()).toBe(true);
    expect(u.isRunning()).toBe(false);
    release();
    expect((await pending).done).toBe(1);
    expect(u.isBusy()).toBe(false);
    const undone = u.undo("all");
    expect(u.isBusy()).toBe(true);
    await undone.catch(() => {});
    expect(u.isBusy()).toBe(false);
  });

  test("apply with a stale remoteRevision reclassifies instead", async () => {
    const { a, u, remotes } = await checked(remoteOf({ genre: "Rock" }));
    remotes.set(1, remoteOf({ genre: "Jazz" }));
    const r = await u.apply([keyOf(a)]);
    expect(r).toEqual({ done: 0, reclassified: 1, failed: [] });
    expect(applies).toEqual([]);
    expect((await resultOf(a))?.remoteRevision).toBe(remoteRevision(remoteOf({ genre: "Jazz" })));
  });

  test("a manual action fails on 429 at once and sets the shared pause", async () => {
    const limited = new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, 120_000);
    let limitNext = false;
    const { a, u } = await checked(remoteOf({ genre: "Rock" }), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (limitNext) {
          limitNext = false;
          throw limited;
        }
        return remoteOf({ genre: "Rock" });
      },
    });
    limitNext = true;
    const r = await u.apply([keyOf(a)]);
    expect(r.done).toBe(0);
    expect(r.failed).toEqual([{ key: keyOf(a), code: "usdbPause|2" }]);
    expect(fetches.length).toBe(1);
    expect(applies).toEqual([]);

    // During the pause the detail fails at once, without asking USDB.
    const error = await u.detail(keyOf(a)).catch((e) => e);
    expect(errorCodeOf(error)).toBe("usdbPause");
    expect(fetches.length).toBe(1);
    expect(sleeps.filter((ms) => ms >= 60_000)).toEqual([]);
  });

  test("a request whose slot comes during a new pause fails without being sent", async () => {
    let failed!: () => void;
    const firstFailed = new Promise<void>((r) => {
      failed = r;
    });
    const u = make([], new Map(), {
      // The second request's slot wait ends only after the first got its 429.
      sleep: async (ms) => {
        sleeps.push(ms);
        await firstFailed;
        clock += ms;
      },
    });
    const limited = new UsdbHttpError("Search failed: 429 Too Many Requests", 429, 60_000);
    const first = u.request(async () => Promise.reject(limited)).catch((e: unknown) => {
      failed();
      return e;
    });
    let sends = 0;
    const second = u
      .request(async () => {
        sends += 1;
      })
      .catch((e: unknown) => e);
    await first;
    expect(errorCodeOf(await second)).toBe("usdbPause");
    expect(sends).toBe(0);
  });

  test("a manual batch during a pause fails its rows at once", async () => {
    const limited = new UsdbHttpError("Lyrics request failed: 429 Too Many Requests", 429, 60_000);
    const a = await addSong(1);
    const b = await addSong(2);
    let limit = false;
    const u = make([a, b], new Map(), {
      fetchLyrics: async (apiId) => {
        fetches.push({ apiId, at: clock });
        if (limit) throw limited;
        return remoteOf({ genre: "Rock" });
      },
    });
    await u.start({ scope: "all", autoApply: false });
    fetches = [];
    sleeps = [];
    limit = true;
    const r = await u.apply([keyOf(a), keyOf(b)]);
    expect(r.failed.map((f) => f.code)).toEqual(["usdbPause|1", "usdbPause|1"]);
    expect(fetches.length).toBe(1);
    expect(sleeps.filter((ms) => ms >= 60_000)).toEqual([]);
  });

  test("a manual media reload fails on 429 for the links at once", async () => {
    let linkCalls = 0;
    const { a, u } = await checked(remoteOf({ gap: 1065 }), {
      fetchLinks: async () => {
        linkCalls += 1;
        if (linkCalls === 1)
          throw new UsdbHttpError("Links request failed: 503 Service Unavailable", 503, null);
        return [{ createdAt: new Date(), link: "https://youtu.be/abc" }];
      },
    });
    const r = await u.apply([keyOf(a)], { reloadMedia: true });
    expect(r.failed.map((f) => f.key)).toEqual([keyOf(a)]);
    expect(linkCalls).toBe(1);
    expect(applies).toEqual([]);
  });

  test("timing with a GAP shift reloads the media from the first link when chosen", async () => {
    const links: YoutubeLink[] = [
      { createdAt: new Date(), link: "https://youtu.be/abc", videoGap: "1.5" },
      { createdAt: new Date(), link: "https://youtu.be/second" },
    ];
    const { a, u } = await checked(remoteOf({ gap: 1065 }), {
      fetchLinks: async () => links,
    });
    expect((await resultOf(a))?.category).toBe("timing");
    const r = await u.apply([keyOf(a)], { reloadMedia: true });
    expect(r).toEqual({ done: 1, reclassified: 0, failed: [] });
    expect(applies[0]!.media).toEqual({ link: "https://youtu.be/abc", videoGap: "1.5" });
    expect((await loadApplied(files().applied))[0]).toMatchObject({ auto: false, category: "timing" });
    expect((await resultOf(a))?.outcome).toBe("resolved");
  });

  test("timing with only longer notes applies the text alone", async () => {
    let linkCalls = 0;
    const { a, u } = await checked(remoteOf({ notes: longer }), {
      fetchLinks: async () => {
        linkCalls += 1;
        return [];
      },
    });
    expect((await resultOf(a))?.category).toBe("timing");
    const r = await u.apply([keyOf(a)]);
    expect(r.done).toBe(1);
    expect(linkCalls).toBe(0);
    expect(applies[0]!.media).toBeUndefined();
  });

  test("timing without a video link fails with usdbNoVideoLink and leaves the file", async () => {
    const { a, u } = await checked(remoteOf({ gap: 1065 }));
    const before = await readFile(join(a.songDir, "song.txt"), "utf8");
    const r = await u.apply([keyOf(a)], { reloadMedia: true });
    expect(r.failed).toEqual([{ key: keyOf(a), code: "usdbNoVideoLink" }]);
    expect(applies).toEqual([]);
    expect(await readFile(join(a.songDir, "song.txt"), "utf8")).toBe(before);
    expect(await resultOf(a)).toMatchObject({ outcome: "error", errorCode: "usdbNoVideoLink", category: "timing" });
  });

  test("an apply with cleanup pending is not logged", async () => {
    const { a, u } = await checked(remoteOf({ genre: "Rock" }), {
      apply: okApply({ cleanupPending: true }),
    });
    const r = await u.apply([keyOf(a)]);
    expect(r.done).toBe(1);
    expect(await loadApplied(files().applied)).toEqual([]);
  });

  test("a new ARTIST updates the library entry", async () => {
    const changes: unknown[] = [];
    const { a, u } = await checked(remoteOf({ artist: "New Artist" }), {
      onEntryChanged: (songDir, change) => {
        changes.push({ songDir, change });
      },
    });
    await u.apply([keyOf(a)]);
    expect(changes).toEqual([{ songDir: a.songDir, change: { artist: "New Artist" } }]);
  });

  test("keepLocal stores the baseline and resolves", async () => {
    const { a, u } = await checked(remoteOf({ genre: "Rock" }));
    const r = await u.keepLocal([keyOf(a)]);
    expect(r).toEqual({ done: 1, reclassified: 0, failed: [] });
    const base = JSON.parse(await readFile(join(a.songDir, "usdbSource.json"), "utf8"));
    expect(base.remoteRevision).toBe(remoteRevision(remoteOf({ genre: "Rock" })));
    expect((await u.list()).rows).toEqual([]);
  });

  test("a kept version is never applied by a later auto run", async () => {
    const { a, u } = await checked(remoteOf({ genre: "Rock" }));
    await u.keepLocal([keyOf(a)]);
    fetches = [];
    clock += 40 * DAY;
    await u.start({ scope: "all", autoApply: true, recheck: true });
    expect(fetches.map((f) => f.apiId)).toEqual([1]);
    expect(applies).toEqual([]);
    expect(await resultOf(a)).toMatchObject({ outcome: "resolved", category: "identical" });
    expect((await u.list()).rows).toEqual([]);
  });

  test("a kept musical edit is not listed again", async () => {
    const { a, u } = await checked(remoteOf(), {}, localText({ notes: longer }));
    await u.keepLocal([keyOf(a)]);
    await u.start({ scope: "all", autoApply: true, recheck: true });
    expect(applies).toEqual([]);
    expect(await resultOf(a)).toMatchObject({ outcome: "resolved", category: "identical" });
  });

  test("GENRE changed differently locally and on USDB is never auto-applied", async () => {
    const a = await addSong(1, localText({ genre: "Schlager" }));
    await writeFile(
      join(a.songDir, "usdbSource.json"),
      JSON.stringify(sourceSnapshot(1, remoteOf())),
    );
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect(await resultOf(a)).toMatchObject({ outcome: "classified", category: "localEdited", unambiguous: false });
  });

  test("a GENRE edited locally travels to the apply as the base, and no rename", async () => {
    const changes: unknown[] = [];
    const a = await addSong(1, localText({ genre: "Schlager", artist: "My Artist" }));
    await writeFile(
      join(a.songDir, "usdbSource.json"),
      JSON.stringify(sourceSnapshot(1, remoteOf())),
    );
    const u = make([a], new Map([[1, remoteOf({ notes: longer })]]), {
      onEntryChanged: (songDir, change) => {
        changes.push({ songDir, change });
      },
    });
    await u.start({ scope: "all", autoApply: true });
    expect(await resultOf(a)).toMatchObject({ category: "timing", outcome: "classified" });
    const r = await u.apply([keyOf(a)]);
    expect(r.done).toBe(1);
    expect(applies[0]!.baseText).toBe(remoteTextOf(remoteOf()));
    expect(changes).toEqual([]);
  });

  test("a manual batch stops after 5 x not found with usdbLoginRequired", async () => {
    const songs = [];
    for (let i = 1; i <= 7; i++) songs.push(await addSong(i));
    const u = make(songs, new Map());
    const r = await u.apply(songs.map(keyOf));
    expect(fetches.map((f) => f.apiId)).toEqual([1, 2, 3, 4, 5]);
    expect(r.failed.map((f) => f.code)).toEqual([
      "usdbNoSong",
      "usdbNoSong",
      "usdbNoSong",
      "usdbNoSong",
      "usdbNoSong",
      "usdbLoginRequired",
      "usdbLoginRequired",
    ]);
  });

  test("undo puts a changed ARTIST back into the library entry", async () => {
    const changes: unknown[] = [];
    const { a, u } = await checked(remoteOf({ artist: "New Artist" }), {
      onEntryChanged: (songDir, change) => {
        changes.push({ songDir, change });
      },
      undo: async () => "undone",
    });
    await u.apply([keyOf(a)]);
    // The library entry now carries the new artist.
    a.artist = "New Artist";
    changes.length = 0;
    const r = await u.undo(keyOf(a));
    expect(r).toEqual({ done: 1, reclassified: 0, failed: [] });
    expect(changes).toEqual([{ songDir: a.songDir, change: { artist: "Artist" } }]);
  });

  test("undo leaves a song changed since the update alone", async () => {
    const { a, u } = await checked(remoteOf({ genre: "Rock" }));
    await u.apply([keyOf(a)]);
    // The fake apply wrote nothing, so song.txt is not revision "w1".
    const r = await u.undo("all");
    expect(r.failed).toEqual([{ key: keyOf(a), code: "usdbUndoChangedSince" }]);
    expect((await loadApplied(files().applied))[0]?.undoneAt).toBeUndefined();
  });

  test("detail returns local and proposed text", async () => {
    const { a, u } = await checked(remoteOf({ genre: "Rock" }));
    const d = await u.detail(keyOf(a));
    expect(d.baseText).toBeUndefined();
    expect(d.localText).toContain("#GENRE:Pop");
    expect(d.proposedText).toContain("#GENRE:Rock");
    expect(d.proposedText).toContain("#MP3:video.mp4");
  });

  test("detail turns an uncoded failure into a coded error the renderer can translate", async () => {
    let calls = 0;
    const { a, u } = await checked(remoteOf({ genre: "Rock" }), {
      fetchLyrics: async () => {
        calls += 1;
        if (calls > 1) throw new Error("socket hang up");
        return remoteOf({ genre: "Rock" });
      },
    });
    const error = await u.detail(keyOf(a)).catch((e) => e);
    expect(errorCodeOf(error)).toBe("usdbSongFailed");
  });

  test("logRecovered logs finished entries once and never conflicts or rollbacks", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    const u = make([a, b], new Map());
    const entry = (e: ResolvedEntry, outcome: RecoveredEntry["outcome"]): RecoveredEntry => ({
      songDir: e.songDir,
      songFile: "song.txt",
      root: roots.r1!,
      apiId: e.apiId,
      outcome,
      trashOpIds: ["op"],
      writtenRevision: `w${e.apiId}`,
      baselineBefore: null,
    });
    await appendApplied(files().applied, {
      at: new Date(T0).toISOString(),
      key: keyOf(b),
      category: "timing",
      auto: false,
      trashOpIds: [],
      rootId: "r1",
      writtenRevision: "w2",
      baselineBefore: null,
      songFile: "song.txt",
    });
    await u.logRecovered([entry(a, "finished"), entry(b, "finished"), entry(a, "conflict"), entry(b, "rolledBack")]);
    const log = await loadApplied(files().applied);
    expect(log.map((l) => [l.key, l.writtenRevision])).toEqual([
      [keyOf(b), "w2"],
      [keyOf(a), "w1"],
    ]);
    await u.logRecovered([entry(a, "finished")]);
    expect((await loadApplied(files().applied)).length).toBe(2);
  });

  test("without a stored USDB version a changed GENRE waits for the user", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect((await u.list()).rows).toMatchObject([
      { key: keyOf(a), outcome: "classified", category: "metadataOnly", unambiguous: false },
    ]);
  });

  test("logRecovered matches a root listed through a junction by its real path", async () => {
    const a = await addSong(1);
    const listed = join(dir, "lib1-link");
    await symlink(roots.r1!, listed, "junction");
    const linked = { ...a, songDir: join(listed, a.relDir!) };
    const u = make([linked], new Map(), {
      rootPath: (id) => (id === "r1" ? listed : null),
      resolveDir: async (songDir) => realpath(songDir),
    });
    await u.logRecovered([
      {
        songDir: await realpath(a.songDir),
        songFile: "song.txt",
        root: await realpath(roots.r1!),
        apiId: 1,
        outcome: "finished",
        trashOpIds: ["op"],
        writtenRevision: "w1",
        baselineBefore: null,
      },
    ]);
    expect((await loadApplied(files().applied)).map((l) => l.key)).toEqual([keyOf(a)]);
  });
});

describe("usdbUpdates pre-release fixes", () => {
  /** The same song on a grid twice as fine. */
  const finerRemote = (o: { genre?: string } = {}): NonNullable<ParsedLyrics> => ({
    ...remoteOf(o),
    headers: { ...songHeaders(o), BPM: "656" } as NonNullable<ParsedLyrics>["headers"],
    lyrics: lyricsOf(NOTES.map(([t, b, l, p, s]): Note => [t, b * 2, l * 2, p, s])),
  });

  test("a gridOnly update stores the baseline and leaves the file alone", async () => {
    const a = await addSong(1);
    const before = await readFile(join(a.songDir, "song.txt"), "utf8");
    const u = make([a], new Map([[1, finerRemote()]]));
    await u.start({ scope: "all", autoApply: true });
    expect(applies).toEqual([]);
    expect(await readFile(join(a.songDir, "song.txt"), "utf8")).toBe(before);
    expect(await loadApplied(files().applied)).toEqual([]);
    expect(await resultOf(a)).toMatchObject({ outcome: "resolved", category: "gridOnly" });
    const base = JSON.parse(await readFile(join(a.songDir, "usdbSource.json"), "utf8"));
    expect(base.remoteRevision).toBe(remoteRevision(finerRemote()));
  });

  test("after a gridOnly baseline a later USDB change is applied, not 'edited by you'", async () => {
    const a = await addSong(1);
    const remotes = new Map<number, ParsedLyrics>([[1, finerRemote()]]);
    const u = make([a], remotes);
    await u.start({ scope: "all", autoApply: true });
    remotes.set(1, finerRemote({ genre: "Rock" }));
    clock += 40 * DAY;
    await u.start({ scope: "all", autoApply: true });
    expect(await resultOf(a)).toMatchObject({ outcome: "resolved", category: "metadataOnly" });
    expect(applies.length).toBe(1);
  });

  test("a gridOnly update is settled during the check also without auto apply", async () => {
    const a = await addSong(1);
    const before = await readFile(join(a.songDir, "song.txt"), "utf8");
    const u = make([a], new Map([[1, finerRemote()]]));
    await u.start({ scope: "all", autoApply: false });
    expect(applies).toEqual([]);
    expect(await readFile(join(a.songDir, "song.txt"), "utf8")).toBe(before);
    expect(await resultOf(a)).toMatchObject({ outcome: "resolved", category: "gridOnly" });
    const base = JSON.parse(await readFile(join(a.songDir, "usdbSource.json"), "utf8"));
    expect(base.remoteRevision).toBe(remoteRevision(finerRemote()));
    expect(await u.list()).toEqual({ rows: [], current: 1, resumable: null });
    const last = events.filter((e) => e.channel === "event:usdbUpdatesProgress").at(-2);
    expect(last?.payload).toMatchObject({ autoApplied: 0, needsReview: 0, errors: 0 });
  });

  test("a gridOnly row stored by an older check still applies as baseline only", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, finerRemote()]]));
    await appendResult(files().results, {
      key: keyOf(a),
      rootId: "r1",
      relDir: a.relDir!,
      apiId: 1,
      artist: a.artist,
      title: a.title,
      checkedAt: new Date(clock).toISOString(),
      outcome: "classified",
      category: "gridOnly",
      unambiguous: true,
      facts: [],
      localRevision: revisionOf(await readFile(join(a.songDir, "song.txt"))),
      remoteRevision: remoteRevision(finerRemote()),
    });
    const before = await readFile(join(a.songDir, "song.txt"));
    // Even with the media choice: the file stays, only the baseline is stored.
    const r = await u.apply([keyOf(a)], { reloadMedia: true });
    expect(r).toEqual({ done: 1, reclassified: 0, failed: [] });
    expect(applies).toEqual([]);
    expect([...(await readFile(join(a.songDir, "song.txt")))]).toEqual([...before]);
    expect((await resultOf(a))?.outcome).toBe("resolved");
  });

  test("gridOnly never rewrites the song file, auto apply or not", async () => {
    // A local-only beat header that a rewrite would have to regrid.
    const text = localText().replace("#MP3:video.mp4", "#MEDLEYSTARTBEAT:12\n#MP3:video.mp4");
    const songs = await Promise.all([1, 2, 3].map((id) => addSong(id, text)));
    const bytes = await Promise.all(songs.map((s) => readFile(join(s.songDir, "song.txt"))));
    const remotes = new Map<number, ParsedLyrics>(songs.map((s) => [s.apiId, finerRemote()]));
    let reads = 0;
    const u = make(songs, remotes, {
      // Checked before the run reaches song 2 and 3: they stay classified.
      entries: () => (reads++ === 0 ? [songs[0]!] : songs),
    });
    await u.start({ scope: "all", autoApply: true });
    await u.start({ scope: "all", autoApply: false });
    // Settled by the check itself, auto apply or not.
    expect(await resultOf(songs[1]!)).toMatchObject({ outcome: "resolved", category: "gridOnly" });
    expect(applies).toEqual([]);
    expect(await loadApplied(files().applied)).toEqual([]);
    for (const [i, s] of songs.entries()) {
      expect([...(await readFile(join(s.songDir, "song.txt")))]).toEqual([...bytes[i]!]);
      const base = JSON.parse(await readFile(join(s.songDir, "usdbSource.json"), "utf8"));
      expect(base.remoteRevision).toBe(remoteRevision(finerRemote()));
      expect((await resultOf(s))?.outcome).toBe("resolved");
    }
  });

  test("timing applies the text only unless the media reload was chosen", async () => {
    let linkCalls = 0;
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf({ gap: 1065 })]]), {
      fetchLinks: async () => {
        linkCalls += 1;
        return [{ createdAt: new Date(), link: "https://youtu.be/abc", videoGap: "1.5" }];
      },
    });
    await u.start({ scope: "all", autoApply: false });
    const r = await u.apply([keyOf(a)]);
    expect(r.done).toBe(1);
    expect(linkCalls).toBe(0);
    expect(applies[0]!.media).toBeUndefined();
  });

  test("5 failed requests in a row stop the run; old results stay", async () => {
    const songs = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((id) => addSong(id)));
    const remotes = new Map<number, ParsedLyrics | Error>(
      songs.map((s) => [s.apiId, remoteOf({ genre: "Rock" })]),
    );
    const u = make(songs, remotes);
    await u.start({ scope: "all", autoApply: false });
    for (const s of songs) remotes.set(s.apiId, new Error("getaddrinfo ENOTFOUND usdb.animux.de"));
    fetches = [];
    events = [];
    await u.start({ scope: "all", autoApply: false, recheck: true });
    expect(fetches.length).toBe(5);
    for (const s of songs)
      expect(await resultOf(s)).toMatchObject({ outcome: "classified", category: "metadataOnly" });
    expect(events).toContainEqual({
      channel: "event:error",
      payload: { context: "usdbUpdates", code: "usdbRequestsFailing", message: "usdbRequestsFailing" },
    });
    // Resumed later, the failed songs are checked again.
    expect(await savedPosition()).toBe(0);
  });

  test("'not found' before a lost login keeps earlier results", async () => {
    const songs = await Promise.all([1, 2, 3, 4, 5].map((id) => addSong(id)));
    const remotes = new Map<number, ParsedLyrics | Error>(
      songs.map((s) => [s.apiId, remoteOf({ genre: "Rock" })]),
    );
    const u = make(songs, remotes);
    await u.start({ scope: "all", autoApply: false });
    for (const s of songs) remotes.set(s.apiId, null);
    events = [];
    await u.start({ scope: "all", autoApply: false, recheck: true });
    expect(events.some((e) => e.channel === "event:error")).toBe(true);
    for (const s of songs)
      expect(await resultOf(s)).toMatchObject({ outcome: "classified", category: "metadataOnly" });
  });

  test("a failed request of a never checked song is recorded as an error", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, new Error("offline")]]));
    await u.start({ scope: "all", autoApply: true });
    expect(await resultOf(a)).toMatchObject({ outcome: "error" });
  });

  test("start, apply, keep and undo refuse while downloads or the video repair run", async () => {
    const a = await addSong(1);
    let other: "downloadsRunning" | "videoRepairRunning" | null = "downloadsRunning";
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]), {
      otherWork: () => other,
    });
    expect(errorCodeOf(await u.start({ scope: "all", autoApply: false }).catch((e) => e))).toBe(
      "downloadsRunning",
    );
    other = "videoRepairRunning";
    for (const call of [() => u.apply([keyOf(a)]), () => u.keepLocal([keyOf(a)]), () => u.undo("all")])
      expect(errorCodeOf(await call().catch((e) => e))).toBe("videoRepairRunning");
    expect(fetches).toEqual([]);
    other = null;
    await u.start({ scope: "all", autoApply: false });
    expect(fetches.length).toBe(1);
  });
});

describe("usdbUpdates panel data", () => {
  test("a song edited on both sides stores what each side changed since the baseline", async () => {
    // Locally a pitch changed; on USDB the singing starts 250 ms earlier.
    const pitched = NOTES.map((n, i): Note => (i === 1 ? [n[0], n[1], n[2], 9, n[4]] : n));
    const a = await withBase(await addSong(1, localText({ notes: pitched })));
    const u = make([a], new Map([[1, remoteOf({ gap: 750 })]]));
    await u.start({ scope: "all", autoApply: true });
    const r = await resultOf(a);
    expect(r).toMatchObject({ outcome: "classified", category: "localEdited" });
    expect(r?.sides?.local).toEqual([{ code: "pitchChanged", count: 1 }]);
    expect(r?.sides?.remote).toContainEqual({ code: "gapShift", ms: -250 });
  });

  test("a song without baseline stores no sides", async () => {
    const a = await addSong(1);
    const u = make([a], new Map([[1, remoteOf({ gap: 750 })]]));
    await u.start({ scope: "all", autoApply: true });
    const r = await resultOf(a);
    expect(r?.category).toBe("timing");
    expect(r?.sides).toBeUndefined();
  });

  test("the list counts the songs that are current", async () => {
    const a = await addSong(1);
    const b = await withBase(await addSong(2));
    const u = make([a, b], new Map([[1, remoteOf()], [2, remoteOf({ gap: 750 })]]));
    await u.start({ scope: "all", autoApply: true });
    const listed = await u.list();
    expect(listed.current).toBe(1);
    expect(listed.rows.map((row) => row.key)).toEqual([keyOf(b)]);
  });

  test("an undone update is listed again, not counted as current", async () => {
    const a = await withBase(await addSong(1));
    const u = make([a], new Map([[1, remoteOf({ genre: "Rock" })]]), {
      undo: async () => "undone",
    });
    await u.start({ scope: "all", autoApply: true });
    expect(await u.list()).toEqual({ rows: [], current: 1, resumable: null });
    expect((await u.undo(keyOf(a))).done).toBe(1);
    const listed = await u.list();
    expect(listed.current).toBe(0);
    expect(listed.rows).toMatchObject([
      { key: keyOf(a), outcome: "classified", category: "metadataOnly", unambiguous: true },
    ]);
  });

  test("current counts only songs still in the library", async () => {
    const a = await addSong(1);
    const b = await addSong(2);
    const u = make([a, b], new Map([[1, remoteOf()], [2, remoteOf()]]));
    await u.start({ scope: "all", autoApply: false });
    expect((await u.list()).current).toBe(2);
    const fewer = make([a], new Map());
    expect((await fewer.list()).current).toBe(1);
  });

  test("a reclassified identical song whose baseline cannot be stored is an error row", async () => {
    const a = await addSong(1);
    const remotes = new Map<number, ParsedLyrics>([[1, remoteOf({ genre: "Rock" })]]);
    const u = make([a], remotes);
    await u.start({ scope: "all", autoApply: false });
    // USDB now matches the file; the file changes right after it was read
    // for the comparison (when the remote text is first built).
    const same = remoteOf();
    let armed = true;
    const lyrics = same.lyrics;
    Object.defineProperty(same, "lyrics", {
      enumerable: true,
      get: () => {
        if (armed) {
          armed = false;
          writeFileSync(join(a.songDir, "song.txt"), `${localText()}\n`);
        }
        return lyrics;
      },
    });
    remotes.set(1, same);
    const r = await u.apply([keyOf(a)]);
    expect(r).toEqual({ done: 0, reclassified: 1, failed: [] });
    expect(await resultOf(a)).toMatchObject({
      outcome: "error",
      category: "identical",
      errorCode: "usdbLocalChanged",
    });
  });
});

describe("usdbUpdates trash restore", () => {
  /** An applied ARTIST change whose apply put op1 into the trash. */
  const appliedSong = async (over: Partial<UsdbUpdatesDeps> = {}) => {
    const changes: unknown[] = [];
    const a = await withBase(await addSong(1));
    const u = make([a], new Map([[1, remoteOf({ artist: "New Artist" })]]), {
      apply: okApply({ baselineBefore: '{"old":true}' }),
      onEntryChanged: (songDir, change) => {
        changes.push({ songDir, change });
      },
      ...over,
    });
    await u.start({ scope: "all", autoApply: false });
    expect((await u.apply([keyOf(a)])).done).toBe(1);
    a.artist = "New Artist";
    changes.length = 0;
    return { a, u, changes };
  };

  test("an op of an open apply names that apply", async () => {
    const { a, u } = await appliedSong();
    expect(await u.appliedOfTrashOp("r1", "op1")).toEqual({ key: keyOf(a), opIds: ["op1"] });
    expect(await u.appliedOfTrashOp("r2", "op1")).toBeNull();
    expect(await u.appliedOfTrashOp("r1", "other")).toBeNull();
  });

  test("an apply the trash put back by itself counts as undone", async () => {
    const { a, u, changes } = await appliedSong();
    await u.settleRestored(keyOf(a), true);
    expect((await loadApplied(files().applied)).at(-1)?.undoneAt).toBeDefined();
    expect(await u.appliedOfTrashOp("r1", "op1")).toBeNull();
    expect((await u.list()).rows.map((r) => r.key)).toEqual([keyOf(a)]);
    expect(await readFile(join(a.songDir, "usdbSource.json"), "utf8")).toBe('{"old":true}');
    expect(changes).toEqual([{ songDir: a.songDir, change: { artist: "Artist" } }]);
  });

  test("without the old song file back the baseline and the entry stay", async () => {
    const { a, u, changes } = await appliedSong();
    const before = await readFile(join(a.songDir, "usdbSource.json"), "utf8");
    await u.settleRestored(keyOf(a), false);
    expect((await loadApplied(files().applied)).at(-1)?.undoneAt).toBeDefined();
    expect(await readFile(join(a.songDir, "usdbSource.json"), "utf8")).toBe(before);
    // The song file keeps the new ARTIST, so the library entry does too.
    expect(changes).toEqual([]);
  });
});
