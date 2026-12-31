import { describe, expect, test } from "bun:test";
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import {
  applyDelta,
  buildLibraryView,
  followDownloaded,
  type LibraryDelta,
  type LibraryQuery,
  prepareEntries,
  type SortKey,
  cleanableSurplus,
} from "./libraryView.ts";

const UNKNOWN = "Unbekannt";
const LOCALE = "de-DE";
const collator = new Intl.Collator(LOCALE);

let nextId = 1;
const entry = (over: Partial<ResolvedEntry> = {}): ResolvedEntry => {
  const id = nextId++;
  return {
    apiId: id,
    artist: `Artist ${id}`,
    title: `Title ${id}`,
    dirName: `dir-${id}`,
    songDir: `J:/songs/dir-${id}`,
    downloadedAt: "2026-01-01T00:00:00.000Z",
    ...over,
  };
};

const query = (over: Partial<LibraryQuery> = {}): LibraryQuery => ({
  text: "",
  language: "",
  genre: "",
  yearFrom: "",
  yearTo: "",
  sortBy: "newest",
  unknownLabel: UNKNOWN,
  ...over,
});

const FIXTURE: ResolvedEntry[] = [
  entry({
    artist: "Ärzte",
    title: "Zu spät",
    language: "German",
    genre: "Punk, Rock",
    year: 1984,
    downloadedAt: "2026-03-01T10:00:00.000Z",
  }),
  entry({
    artist: "abba",
    title: "Waterloo",
    language: "English; Swedish",
    genre: "Pop",
    year: 1974,
    downloadedAt: "2026-05-02T09:00:00.000Z",
  }),
  entry({
    artist: "Zaz",
    title: "Je veux",
    language: "French",
    genre: "",
    downloadedAt: "2026-05-02T09:00:00.000Z",
  }),
  entry({
    artist: "Beyoncé",
    title: "halo",
    language: "English/English",
    genre: " , ",
    year: 2008,
    downloadedAt: "2025-12-31T23:59:59.999Z",
  }),
  entry({
    artist: "ABBA",
    title: "Über den Wolken",
    genre: "Pop / Schlager",
    year: 1974,
    downloadedAt: "2026-05-02T09:00:00.001Z",
  }),
  entry({
    artist: "Nena",
    title: "99 Luftballons",
    language: "German, Japanese",
    genre: "Pop",
    year: 1983,
    downloadedAt: "2024-01-15T00:00:00.000Z",
    offline: true,
  }),
];

// The logic DownloadedView used before it moved to libraryView.ts.
const legacy = (entries: ResolvedEntry[], c: LibraryQuery) => {
  const splitValues = (raw: string | undefined): string[] => {
    if (!raw) return [c.unknownLabel];
    const parts = raw
      .split(/[,;/]/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    return parts.length > 0 ? parts : [c.unknownLabel];
  };
  const q = c.text.trim().toLowerCase();
  const from = c.yearFrom ? Number.parseInt(c.yearFrom, 10) : null;
  const to = c.yearTo ? Number.parseInt(c.yearTo, 10) : null;
  const matchesText = (e: ResolvedEntry): boolean =>
    !q ||
    e.artist.toLowerCase().includes(q) ||
    e.title.toLowerCase().includes(q);
  const matchesLang = (e: ResolvedEntry): boolean =>
    !c.language || splitValues(e.language).includes(c.language);
  const matchesGenre = (e: ResolvedEntry): boolean =>
    !c.genre || splitValues(e.genre).includes(c.genre);
  const matchesYear = (e: ResolvedEntry): boolean => {
    if (from !== null && (e.year === undefined || e.year < from)) return false;
    if (to !== null && (e.year === undefined || e.year > to)) return false;
    return true;
  };
  const facetOptions = (
    pool: ResolvedEntry[],
    field: "language" | "genre",
  ): Array<[string, number]> => {
    const counts = new Map<string, number>();
    for (const e of pool) {
      for (const v of splitValues(e[field])) {
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => {
      if (a[0] === c.unknownLabel) return 1;
      if (b[0] === c.unknownLabel) return -1;
      return a[0].localeCompare(b[0], LOCALE);
    });
  };
  const rows = entries.filter(
    (e) =>
      matchesText(e) && matchesLang(e) && matchesGenre(e) && matchesYear(e),
  );
  switch (c.sortBy) {
    case "artist":
      rows.sort((a, b) => a.artist.localeCompare(b.artist, LOCALE));
      break;
    case "title":
      rows.sort((a, b) => a.title.localeCompare(b.title, LOCALE));
      break;
    case "year":
      rows.sort(
        (a, b) =>
          (a.year ?? Number.MAX_SAFE_INTEGER) -
          (b.year ?? Number.MAX_SAFE_INTEGER),
      );
      break;
    default:
      rows.sort((a, b) => b.downloadedAt.localeCompare(a.downloadedAt));
  }
  return {
    rows,
    facets: {
      languages: facetOptions(
        entries.filter(
          (e) => matchesText(e) && matchesGenre(e) && matchesYear(e),
        ),
        "language",
      ),
      genres: facetOptions(
        entries.filter(
          (e) => matchesText(e) && matchesLang(e) && matchesYear(e),
        ),
        "genre",
      ),
    },
  };
};

const build = (entries: ResolvedEntry[], q: LibraryQuery) =>
  buildLibraryView(prepareEntries(entries), q, collator);

const artists = (rows: ResolvedEntry[]) => rows.map((e) => e.artist);

describe("buildLibraryView", () => {
  const texts = ["", "  ", "abba", " ÄRZ ", "halo", "über", "nothing"];
  const languages = ["", "English", "German", "Japanese", UNKNOWN, "Klingon"];
  const genres = ["", "Pop", "Rock", "Schlager", UNKNOWN];
  const years: Array<[string, string]> = [
    ["", ""],
    ["1980", ""],
    ["", "1983"],
    ["1974", "1974"],
    ["2000", "1990"],
  ];
  const sorts: SortKey[] = ["newest", "artist", "title", "year"];

  test("matches the previous view logic for every filter and sort", () => {
    for (const text of texts)
      for (const language of languages)
        for (const genre of genres)
          for (const [yearFrom, yearTo] of years)
            for (const sortBy of sorts) {
              const q = query({
                text,
                language,
                genre,
                yearFrom,
                yearTo,
                sortBy,
              });
              expect(build(FIXTURE, q)).toEqual(legacy(FIXTURE, q));
            }
  });

  test("sorts by artist, title and year", () => {
    expect(artists(build(FIXTURE, query({ sortBy: "artist" })).rows)).toEqual([
      "abba",
      "ABBA",
      "Ärzte",
      "Beyoncé",
      "Nena",
      "Zaz",
    ]);
    expect(
      build(FIXTURE, query({ sortBy: "title" })).rows.map((e) => e.title),
    ).toEqual([
      "99 Luftballons",
      "halo",
      "Je veux",
      "Über den Wolken",
      "Waterloo",
      "Zu spät",
    ]);
    // Entries without a year go last.
    expect(
      build(FIXTURE, query({ sortBy: "year" })).rows.map((e) => e.year),
    ).toEqual([1974, 1974, 1983, 1984, 2008, undefined]);
  });

  test("newestFirstSortsByIsoTimestamp", () => {
    const { rows } = build(FIXTURE, query());
    expect(artists(rows)).toEqual([
      "ABBA",
      "abba",
      "Zaz",
      "Ärzte",
      "Beyoncé",
      "Nena",
    ]);
  });

  test("facets put the unknown label last", () => {
    const { facets } = build(FIXTURE, query());
    expect(facets.languages.at(-1)).toEqual([UNKNOWN, 1]);
    expect(facets.genres.at(-1)).toEqual([UNKNOWN, 2]);
  });

  test("leaves the input order untouched", () => {
    const prepared = prepareEntries(FIXTURE);
    buildLibraryView(prepared, query({ sortBy: "artist" }), collator);
    expect(prepared.map((p) => p.entry)).toEqual(FIXTURE);
  });

  test("handles 30,000 entries in under 150 ms", () => {
    const languagePool = ["German", "English", "French, English", undefined];
    const genrePool = ["Pop", "Rock; Pop", "Schlager", undefined];
    const many = Array.from({ length: 30_000 }, (_, i) => {
      const scrambled = (i * 7919) % 30_000;
      return entry({
        artist: `Interpret ${scrambled} Ä`,
        title: `Titel ${(i * 104_729) % 30_000}`,
        language: languagePool[i % 4],
        genre: genrePool[i % 4],
        year: 1960 + (i % 60),
        downloadedAt: new Date(1_700_000_000_000 + scrambled * 1000)
          .toISOString(),
      });
    });
    const prepared = prepareEntries(many);
    for (const sortBy of sorts) {
      const q = query({ sortBy });
      buildLibraryView(prepared, q, collator); // warm-up
      const times = [0, 1, 2].map(() => {
        const start = performance.now();
        buildLibraryView(prepared, q, collator);
        return performance.now() - start;
      });
      const median = times.sort((a, b) => a - b)[1] as number;
      expect(median).toBeLessThan(150);
    }
  });

  describe("USDB quality", () => {
    const rated = [
      entry({ title: "three", rating: 3, views: 900 }),
      entry({ title: "none" }),
      entry({ title: "five", rating: 5, views: 10, songcheck: true }),
      entry({
        title: "four-half",
        rating: 4.5,
        views: 50,
        goldenNotes: true,
        songcheck: false,
      }),
      entry({ title: "four-half-seen", rating: 4.5, views: 700 }),
      entry({ title: "views-only", views: 20, goldenNotes: false }),
    ];
    const titles = (over: Partial<LibraryQuery>): string[] =>
      buildLibraryView(prepareEntries(rated), query(over), collator).rows.map(
        (e) => e.title,
      );

    test("sorts by rating, highest first, unrated last, ties by views", () => {
      expect(titles({ sortBy: "rating" })).toEqual([
        "five",
        "four-half-seen",
        "four-half",
        "three",
        "views-only",
        "none",
      ]);
    });

    test("sorts by views, most first, entries without views last", () => {
      expect(titles({ sortBy: "views" })).toEqual([
        "three",
        "four-half-seen",
        "four-half",
        "views-only",
        "five",
        "none",
      ]);
    });

    test("without a quality filter every entry stays", () => {
      expect(titles({})).toHaveLength(rated.length);
      expect(
        titles({ songcheckOnly: false, goldenOnly: false, minRating: 0 }),
      ).toHaveLength(rated.length);
    });

    test("songcheck only keeps the checked songs, not unknown or false", () => {
      expect(titles({ songcheckOnly: true })).toEqual(["five"]);
    });

    test("golden notes only keeps the songs known to have them", () => {
      expect(titles({ goldenOnly: true })).toEqual(["four-half"]);
    });

    test("a minimum rating hides lower and unrated songs", () => {
      expect(titles({ minRating: 4, sortBy: "rating" })).toEqual([
        "five",
        "four-half-seen",
        "four-half",
      ]);
      expect(titles({ minRating: 3 })).toHaveLength(4);
    });

    test("quality filters combine and narrow the facets", () => {
      const view = buildLibraryView(
        prepareEntries([
          entry({ language: "German", rating: 5, songcheck: true }),
          entry({ language: "English", rating: 2, songcheck: true }),
          entry({ language: "French" }),
        ]),
        query({ songcheckOnly: true, minRating: 4 }),
        collator,
      );
      expect(view.rows).toHaveLength(1);
      expect(view.facets.languages).toEqual([["German", 1]]);
    });
  });
});

describe("applyDelta", () => {
  const a = entry({ artist: "a", songDir: "J:/a" });
  const b = entry({ artist: "b", songDir: "J:/b" });
  const c = entry({ artist: "c", songDir: "J:/c" });

  test("upsert replaces by songDir and puts the entry first", () => {
    const changed = { ...b, title: "new" };
    expect(applyDelta([a, b], { upsert: [changed], remove: [] })).toEqual([
      changed,
      a,
    ]);
    expect(applyDelta([a, b], { upsert: [c], remove: [] })).toEqual([c, a, b]);
  });

  test("remove drops by songDir", () => {
    expect(applyDelta([a, b, c], { upsert: [], remove: ["J:/b"] })).toEqual([
      a,
      c,
    ]);
  });
});

describe("followDownloaded", () => {
  const a = entry({ songDir: "J:/a" });
  const b = entry({ songDir: "J:/b" });
  const c = entry({ songDir: "J:/c" });

  /** Fake bridge: events are emitted by hand, the snapshot resolves on demand. */
  const setup = (initial: ResolvedEntry[]) => {
    const listeners = new Map<string, (payload: never) => void>();
    let resolve: (list: ResolvedEntry[] | undefined) => void = () => {};
    const snapshot = new Promise<ResolvedEntry[] | undefined>((r) => {
      resolve = r;
    });
    let list = initial;
    const off = followDownloaded(
      {
        on: (channel, listener) => {
          listeners.set(channel, listener as (payload: never) => void);
          return () => listeners.delete(channel);
        },
        getEventState: () => snapshot as Promise<never>,
      },
      (update) => {
        list = update(list);
      },
    );
    return {
      off,
      list: () => list,
      listeners,
      full: (next: ResolvedEntry[]) =>
        listeners.get("event:downloadedChanged")?.(next as never),
      delta: (delta: LibraryDelta) =>
        listeners.get("event:downloadedDelta")?.(delta as never),
      answer: async (next: ResolvedEntry[] | undefined) => {
        resolve(next);
        await snapshot;
        await Promise.resolve();
      },
    };
  };

  test("recovers a delta sent before the subscription", async () => {
    // Main already added b; its delta went out before anyone listened.
    const view = setup([a]);
    await view.answer([b, a]);
    expect(view.list()).toEqual([b, a]);
  });

  test("keeps deltas that arrive while the snapshot is on its way", async () => {
    const view = setup([a]);
    view.delta({ upsert: [c], remove: [] });
    await view.answer([b, a]);
    expect(view.list()).toEqual([c, b, a]);
  });

  test("a full list wins over a later snapshot", async () => {
    const view = setup([a]);
    view.full([c]);
    await view.answer([a]);
    expect(view.list()).toEqual([c]);
  });

  test("applies deltas after the snapshot", async () => {
    const view = setup([a]);
    await view.answer([a, b]);
    view.delta({ upsert: [], remove: ["J:/a"] });
    expect(view.list()).toEqual([b]);
  });

  test("unsubscribes and ignores a late snapshot", async () => {
    const view = setup([a]);
    view.off();
    await view.answer([b]);
    expect(view.list()).toEqual([a]);
    expect(view.listeners.size).toBe(0);
  });
});

test("cleanableSurplus counts only the folders the bulk cleanup takes", () => {
  expect(
    cleanableSurplus([
      { entries: 2 },
      { entries: 3 },
      { entries: 2, conflictIds: [1, 7] },
    ]),
  ).toBe(3);
});
