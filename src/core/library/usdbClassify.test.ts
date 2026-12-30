import { describe, expect, test } from "bun:test";
import { parseSongTxt } from "../edit/songTxt.ts";
import { classifyUsdbUpdate, moveLocalBeatHeaders, type UsdbFact } from "./usdbClassify.ts";
import { mergeUsdbUpdate } from "./usdbMerge.ts";
import { applyVideoGapShift } from "./videoGapShift.ts";

type Note = [type: string, beat: number, length: number, pitch: number, syllable: string];

const HEADERS = ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Pop", "#MP3:song.mp3"];

/** The local fixture: eight notes in three lines, four of them rap. */
const NOTES: Note[] = [
  [":", 0, 4, 5, "Oh"],
  [":", 4, 4, 7, " ba"],
  [":", 12, 2, 5, "by"],
  ["*", 16, 4, 9, " one"],
  ["R", 24, 2, 0, "more"],
  ["R", 26, 2, 0, " time"],
  ["R", 28, 2, 0, " yeah"],
  ["R", 30, 2, 0, " yeah"],
];
/** Index of the note each line break follows, and its beat. */
const BREAKS = new Map([
  [1, 10],
  [3, 22],
]);

const song = (
  opts: {
    bpm?: number;
    gap?: number;
    headers?: string[];
    notes?: Note[];
    breaks?: Map<number, number>;
    factor?: number;
    end?: boolean;
  } = {},
): string => {
  const factor = opts.factor ?? 1;
  const lines = [
    ...(opts.headers ?? HEADERS),
    `#BPM:${opts.bpm ?? 328}`,
    `#GAP:${opts.gap ?? 1000}`,
  ];
  const breaks = opts.breaks ?? BREAKS;
  (opts.notes ?? NOTES).forEach(([type, beat, length, pitch, syllable], i) => {
    lines.push(`${type} ${beat * factor} ${length * factor} ${pitch} ${syllable}`);
    const breakBeat = breaks.get(i);
    if (breakBeat !== undefined) lines.push(`- ${breakBeat * factor}`);
  });
  if (opts.end !== false) lines.push("E");
  return `${lines.join("\n")}\n`;
};

const codes = (facts: UsdbFact[]) => facts.map((f) => f.code);

describe("classifyUsdbUpdate", () => {
  test("the same file is identical", () => {
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song() });
    expect(r.category).toBe("identical");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([]);
  });

  test("a local file that differs musically from the base is localEdited", () => {
    const edited = NOTES.map((n, i): Note => (i === 2 ? [n[0], n[1], n[2], 11, n[4]] : n));
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ notes: edited }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock"] }),
    });
    expect(r.category).toBe("localEdited");
    expect(r.unambiguous).toBe(false);
  });

  test("an unchanged base does not make a file localEdited", () => {
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song(),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("metadataOnly");
  });

  test("the same notes on a finer grid are gridOnly", () => {
    const r = classifyUsdbUpdate({
      localText: song({ bpm: 328 }),
      remoteText: song({ bpm: 492, factor: 1.5 }),
    });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
    expect(r.facts).toContainEqual({ code: "bpm", from: 328, to: 492 });
  });

  test("two extra notes on the finer grid are content", () => {
    const more: Note[] = [...NOTES, [":", 34, 2, 4, " la"], [":", 36, 2, 4, " la"]];
    const r = classifyUsdbUpdate({
      localText: song({ bpm: 328 }),
      remoteText: song({ bpm: 492, factor: 1.5, notes: more }),
    });
    expect(r.category).toBe("content");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toContainEqual({ code: "notesAdded", count: 2 });
  });

  test("only a different GENRE is metadataOnly and unambiguous when the base proves USDB changed it", () => {
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song(),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
    expect(r.facts).toEqual([{ code: "metadata", key: "GENRE", from: "Pop", to: "Rock" }]);
  });

  test("without a base, a GENRE that differs locally waits for the user", () => {
    const r = classifyUsdbUpdate({
      localText: song(),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([{ code: "metadata", key: "GENRE", from: "Pop", to: "Rock" }]);
  });

  test("without a base, a GENRE missing locally that USDB adds is still unambiguous", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#MP3:song.mp3"] }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
  });

  test("a different TITLE is metadataOnly but never unambiguous", () => {
    const r = classifyUsdbUpdate({
      localText: song(),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Other", "#GENRE:Pop", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(false);
  });

  test("a header only the local file has is kept, not reported", () => {
    const r = classifyUsdbUpdate({
      localText: song(),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#MP3:song.mp3"] }),
    });
    expect(r).toEqual({ category: "identical", unambiguous: false, facts: [] });
  });

  test("a local-only header does not block an otherwise unambiguous update", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: [...HEADERS, "#PREVIEWSTART:12.5"] }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Pop", "#YEAR:1999"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
    expect(codes(r.facts)).toEqual(["metadata"]);
  });

  test("local headers like #MP3 and #VIDEO are not compared", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: [...HEADERS, "#VIDEO:video.mp4", "#VIDEOGAP:1.5"] }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Pop"] }),
    });
    expect(r.category).toBe("identical");
  });

  test("GAP +65 ms is timing", () => {
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song({ gap: 1065 }) });
    expect(r.category).toBe("timing");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toContainEqual({ code: "gapShift", ms: 65 });
  });

  test("GAP +4 ms with the same BPM is timing, not gridOnly", () => {
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song({ gap: 1004 }) });
    expect(r.category).toBe("timing");
    expect(r.facts).toContainEqual({ code: "gapShift", ms: 4 });
  });

  describe("tolerance on a coarse grid", () => {
    // Local BPM 250: one beat is 60 ms, so the tolerance is capped at 25 ms.
    // Remote BPM 7500: one beat is 2 ms, beats are local beats x 30.
    const shifted = (beats: number): Note[] =>
      NOTES.map((n, i): Note => (i === 3 ? [n[0], n[1] * 30 + beats, n[2] * 30, n[3], n[4]] : [n[0], n[1] * 30, n[2] * 30, n[3], n[4]]));
    const breaks = new Map([...BREAKS].map(([i, b]) => [i, b * 30]));

    test("a note 24 ms off counts as the same note", () => {
      const r = classifyUsdbUpdate({
        localText: song({ bpm: 250 }),
        remoteText: song({ bpm: 7500, notes: shifted(12), breaks }),
      });
      expect(r.category).toBe("gridOnly");
      expect(r.facts).toContainEqual({ code: "onsetShift", meanMs: 3, maxMs: 24 });
    });

    test("a note 26 ms off is timing", () => {
      const r = classifyUsdbUpdate({
        localText: song({ bpm: 250 }),
        remoteText: song({ bpm: 7500, notes: shifted(13), breaks }),
      });
      expect(r.category).toBe("timing");
      expect(r.unambiguous).toBe(false);
    });
  });

  test("a missing leading space is a syllable change", () => {
    const changed = NOTES.map((n, i): Note => (i === 1 ? [n[0], n[1], n[2], n[3], "ba"] : n));
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song({ notes: changed }) });
    expect(r.category).toBe("content");
    expect(r.facts).toContainEqual({ code: "syllableChanged", count: 1 });
  });

  test("a line break after another note is content and not unambiguous", () => {
    const r = classifyUsdbUpdate({
      localText: song(),
      remoteText: song({ breaks: new Map([[0, 4], [3, 22]]) }),
    });
    expect(r.category).toBe("content");
    expect(r.unambiguous).toBe(false);
    expect(codes(r.facts)).toContain("breaksMoved");
  });

  describe("RELATIVE files", () => {
    const relative = [
      ...HEADERS,
      "#BPM:328",
      "#GAP:1000",
      "#RELATIVE:YES",
      ": 0 4 5 Oh",
      ": 4 4 7  ba",
      "- 10 12",
      ": 0 2 5 by",
      "* 4 4 9  one",
      "- 10 12",
      "R 0 2 0 more",
      "R 2 2 0  time",
      "R 4 2 0  yeah",
      "R 6 2 0  yeah",
      "E",
      "",
    ].join("\n");

    test("against an absolute file with the same BPM: identical", () => {
      const r = classifyUsdbUpdate({ localText: relative, remoteText: song() });
      expect(r.category).toBe("identical");
    });

    test("against an absolute file on a finer grid: gridOnly", () => {
      const r = classifyUsdbUpdate({
        localText: relative,
        remoteText: song({ bpm: 492, factor: 1.5 }),
      });
      expect(r.category).toBe("gridOnly");
      expect(r.unambiguous).toBe(true);
    });
  });

  test("a duet written P1, P2, P1 is compared per voice", () => {
    const head = ["#ARTIST:A", "#TITLE:T", "#BPM:300", "#GAP:0"];
    const local = [
      ...head,
      "P1",
      ": 0 2 5 one",
      ": 2 2 5  two",
      "P2",
      ": 4 2 7 three",
      ": 6 2 7  four",
      "P1",
      ": 10 2 5 five",
      "E",
    ].join("\n");
    const remote = [
      ...head,
      "P1",
      ": 0 2 5 one",
      ": 2 2 5  two",
      "- 8",
      ": 10 2 5 five",
      "P2",
      ": 4 2 7 three",
      ": 6 2 7  four",
      "E",
    ].join("\n");
    const r = classifyUsdbUpdate({ localText: local, remoteText: remote });
    expect(r.category).not.toBe("content");
    expect(r.category).toBe("identical");
  });

  test("an added end marker fixes an error and is unambiguous", () => {
    const r = classifyUsdbUpdate({ localText: song({ end: false }), remoteText: song() });
    expect(r.category).toBe("fixesErrors");
    expect(r.unambiguous).toBe(true);
    expect(r.facts).toContainEqual({ code: "errorFixed", issue: "endMarkerMissing" });
  });

  test("a missing local TITLE filled in by USDB is a clean fix", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: ["#ARTIST:Artist", "#GENRE:Pop"] }),
      remoteText: song(),
    });
    expect(r.unambiguous).toBe(true);
    expect(r.facts).toContainEqual({ code: "errorFixed", issue: "artistTitleMissing" });
  });

  test("an unreadable local file is content and never unambiguous", () => {
    const local = song().replace("#ARTIST:Artist", "ARTIST:x");
    const r = classifyUsdbUpdate({ localText: local, remoteText: song() });
    expect(r.category).toBe("content");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([{ code: "localUnreadable" }]);
  });

  test("four raps turned freestyle are content with one typeChanged fact", () => {
    const changed = NOTES.map((n): Note => (n[0] === "R" ? ["F", n[1], n[2], n[3], n[4]] : n));
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song({ notes: changed }) });
    expect(r.category).toBe("content");
    expect(r.facts).toContainEqual({ code: "typeChanged", from: "R", to: "F", count: 4 });
  });

  test("a changed #START is timing", () => {
    const r = classifyUsdbUpdate({
      localText: song(),
      remoteText: song({ headers: [...HEADERS, "#START:12.5"] }),
    });
    expect(r.category).toBe("timing");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([{ code: "timingHeader", key: "START", to: "12.5" }]);
  });

  test("a changed #PREVIEWSTART is a timingHeader fact, not metadata", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: [...HEADERS, "#PREVIEWSTART:30"] }),
      remoteText: song({ headers: [...HEADERS, "#PREVIEWSTART:42,5"] }),
    });
    expect(r.category).toBe("timing");
    expect(r.facts).toEqual([
      { code: "timingHeader", key: "PREVIEWSTART", from: "30", to: "42,5" },
    ]);
  });

  const longer = NOTES.map((n, i): Note => (i === 2 ? [n[0], n[1], 3, n[3], n[4]] : n));

  test("a note that only gets longer is timing with a lengthChanged fact", () => {
    const r = classifyUsdbUpdate({ localText: song(), remoteText: song({ notes: longer }) });
    expect(r.category).toBe("timing");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([{ code: "lengthChanged", count: 1 }]);
  });

  test("a note length edited since the base is localEdited", () => {
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ notes: longer }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock", "#MP3:song.mp3"] }),
    });
    expect(r.category).toBe("localEdited");
    expect(r.unambiguous).toBe(false);
  });

  test("a local metadata edit since the base is not localEdited", () => {
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Schlager", "#MP3:song.mp3"] }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Schlager"] }),
    });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
  });

  test("without a usable BPM a changed beat is timing, never identical", () => {
    const moved = NOTES.map((n, i): Note => (i === 2 ? [n[0], 13, n[2], n[3], n[4]] : n));
    const r = classifyUsdbUpdate({
      localText: song({ bpm: 0 }),
      remoteText: song({ bpm: 0, notes: moved }),
    });
    expect(r.category).toBe("timing");
    expect(r.facts).toContainEqual({ code: "notesMoved", count: 1 });
  });

  test("without a usable BPM a changed GAP is a timingHeader fact", () => {
    const r = classifyUsdbUpdate({
      localText: song({ bpm: 0 }),
      remoteText: song({ bpm: 0, gap: 1200 }),
    });
    expect(r.category).toBe("timing");
    expect(r.facts).toContainEqual({ code: "timingHeader", key: "GAP", from: "1000", to: "1200" });
  });
});

describe("classifyUsdbUpdate against the stored USDB version", () => {
  const withGenre = (genre: string, extra: string[] = ["#MP3:song.mp3"]) => [
    "#ARTIST:Artist",
    "#TITLE:Title",
    `#GENRE:${genre}`,
    ...extra,
  ];
  const edited = NOTES.map((n, i): Note => (i === 2 ? [n[0], n[1], n[2], 11, n[4]] : n));

  test("USDB unchanged since the base is identical, whatever the local metadata", () => {
    // "Keep local version": the base is the USDB version the user turned down.
    const usdb = song({ headers: withGenre("Rock", []) });
    const r = classifyUsdbUpdate({ localText: song(), remoteText: usdb, baseText: usdb });
    expect(r).toEqual({ category: "identical", unambiguous: false, facts: [] });
  });

  test("USDB unchanged since the base is identical, whatever the local notes", () => {
    const usdb = song({ headers: withGenre("Pop", []) });
    const r = classifyUsdbUpdate({
      localText: song({ notes: edited }),
      remoteText: usdb,
      baseText: usdb,
    });
    expect(r).toEqual({ category: "identical", unambiguous: false, facts: [] });
  });

  test("a GENRE edited locally stays out when USDB changed only the grid", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song({ headers: withGenre("Schlager") }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: withGenre("Pop", []) }),
    });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
    expect(r.facts.some((f) => f.code === "metadata")).toBe(false);
  });

  test("a GENRE edited locally alone against an unchanged USDB GENRE is identical", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song({ headers: withGenre("Schlager") }),
      // Not the base text, but nothing in it differs: no shortcut.
      remoteText: song({ headers: withGenre("Pop ", []) }),
    });
    expect(r.category).toBe("identical");
  });

  test("a GENRE deleted locally is not offered back", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#MP3:song.mp3"] }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: withGenre("Pop", []) }),
    });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
    expect(r.facts.some((f) => f.code === "metadata")).toBe(false);
  });

  test("a YEAR added locally is not a local header USDB removes", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song({ headers: withGenre("Pop", ["#YEAR:1999", "#MP3:song.mp3"]) }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: withGenre("Pop", []) }),
    });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
  });

  test("GENRE changed differently on both sides is for the user to decide", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song({ headers: withGenre("Schlager") }),
      remoteText: song({ headers: withGenre("Rock", []) }),
    });
    expect(r.category).toBe("localEdited");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toContainEqual({ code: "metadata", key: "GENRE", from: "Schlager", to: "Rock" });
  });

  test("a GENRE changed on USDB only is still metadataOnly and unambiguous", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: withGenre("Pop", []) }),
      localText: song(),
      remoteText: song({ headers: withGenre("Rock", []) }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
    expect(r.facts).toEqual([{ code: "metadata", key: "GENRE", from: "Pop", to: "Rock" }]);
  });

  test("without a base a local GENRE is offered for replacement, but waits for the user", () => {
    const r = classifyUsdbUpdate({
      localText: song({ headers: withGenre("Schlager") }),
      remoteText: song({ headers: withGenre("Rock", []) }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toEqual([{ code: "metadata", key: "GENRE", from: "Schlager", to: "Rock" }]);
  });
});

describe("classifyUsdbUpdate with a folded video offset", () => {
  const usdb = song({ gap: 9800 });
  const shifted = applyVideoGapShift(
    song({ gap: 9800, headers: [...HEADERS, "#VIDEOGAP:148.2"] }),
    148.2,
  );

  test("a shifted song equals the unchanged USDB version", () => {
    expect(shifted).toContain("#GAP:158000");
    const result = classifyUsdbUpdate({ localText: shifted, remoteText: usdb });
    expect(result.category).toBe("identical");
    expect(result.facts).toEqual([]);
  });

  test("a genre change on USDB stays metadata only", () => {
    const result = classifyUsdbUpdate({
      localText: shifted,
      remoteText: usdb.replace("#GENRE:Pop", "#GENRE:Rock"),
      baseText: usdb,
    });
    expect(result.category).toBe("metadataOnly");
    expect(result.unambiguous).toBe(true);
  });

  test("a shifted base is compared unshifted", () => {
    const result = classifyUsdbUpdate({
      localText: usdb,
      remoteText: usdb.replace("#GENRE:Pop", "#GENRE:Rock"),
      baseText: shifted,
    });
    expect(result.category).toBe("metadataOnly");
  });

  test("a marker that cannot be removed is unreadable", () => {
    const broken = shifted.replace("#DLHVIDEOGAP:148.2", "#DLHVIDEOGAP:x");
    for (const input of [
      { localText: broken, remoteText: usdb },
      { localText: shifted, remoteText: usdb, baseText: broken },
    ])
      expect(classifyUsdbUpdate(input)).toEqual({
        category: "content",
        unambiguous: false,
        facts: [{ code: "localUnreadable" }],
      });
  });
});

describe("local-only beat headers on a new grid", () => {
  const local =
    "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:40\n#MP3:a.mp3\n: 0 4 5 la\n: 8 4 5 la\n: 40 4 5 x\nE\n";
  const finer =
    "#ARTIST:A\n#TITLE:T\n#BPM:600\n#GAP:1000\n: 0 8 5 la\n: 16 8 5 la\n: 80 8 5 x\nE\n";

  test("a grid change alone is gridOnly and unambiguous, nothing reported about the header", () => {
    const r = classifyUsdbUpdate({ localText: local, remoteText: finer });
    expect(r.category).toBe("gridOnly");
    expect(r.unambiguous).toBe(true);
    expect(codes(r.facts)).toEqual(["bpm"]);
  });

  test("USDB's own MEDLEYSTARTBEAT on the new grid is the same", () => {
    const r = classifyUsdbUpdate({
      localText: local,
      remoteText: finer.replace("#GAP:1000\n", "#GAP:1000\n#MEDLEYSTARTBEAT:80\n"),
    });
    expect(r.category).toBe("gridOnly");
  });

  test("a grid change with new metadata is metadataOnly: the rewrite brings the grid", () => {
    const r = classifyUsdbUpdate({
      localText: local,
      remoteText: finer.replace("#TITLE:T\n", "#TITLE:T\n#YEAR:1999\n"),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
    expect(codes(r.facts)).toEqual(["bpm", "metadata"]);
  });

  test("rounding that moves the header more than half a beat is reported and blocks", () => {
    const coarse = (extra: string) =>
      `#ARTIST:A\n#TITLE:T\n${extra}#BPM:120\n#GAP:1000\n: 0 4 5 la\n: 4 4 5 la\n: 16 4 5 x\nE\n`;
    const fine =
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:41\n: 0 10 5 la\n: 10 10 5 la\n: 40 10 5 x\nE\n";
    const r = classifyUsdbUpdate({ localText: fine, remoteText: coarse("#YEAR:1999\n") });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toContainEqual({
      code: "beatHeaderRounded",
      key: "MEDLEYSTARTBEAT",
      from: "41",
      to: "16",
    });
  });

  test("a header that falls outside the song is dropped with a fact", () => {
    const r = classifyUsdbUpdate({
      localText: local.replace("#MEDLEYSTARTBEAT:40", "#MEDLEYENDBEAT:400"),
      remoteText: finer.replace("#TITLE:T\n", "#TITLE:T\n#YEAR:1999\n"),
    });
    expect(r.unambiguous).toBe(false);
    expect(r.facts).toContainEqual({ code: "beatHeaderDropped", key: "MEDLEYENDBEAT", from: "400" });
  });
});

describe("gridOnly baseline (the file keeps its grid)", () => {
  test("a local file on the old grid of an unchanged base is not edited by you", () => {
    const base = song({ bpm: 492, factor: 1.5, headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Pop"] });
    const r = classifyUsdbUpdate({
      baseText: base,
      localText: song({ bpm: 328 }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock"] }),
    });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
  });

  test("a real local edit on top of the old grid still is", () => {
    const edited = NOTES.map((n, i): Note => (i === 2 ? [n[0], n[1], n[2], 11, n[4]] : n));
    const base = song({ bpm: 492, factor: 1.5, headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Pop"] });
    const r = classifyUsdbUpdate({
      baseText: base,
      localText: song({ bpm: 328, notes: edited }),
      remoteText: song({ bpm: 492, factor: 1.5, headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock"] }),
    });
    expect(r.category).toBe("localEdited");
  });
});

describe("moveLocalBeatHeaders follows the notes", () => {
  const L =
    "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:40\n#MEDLEYENDBEAT:60\n: 0 4 5 la\n: 40 4 5 x\n: 60 4 5 y\nE\n";
  const moves = (local: string, remote: string) =>
    moveLocalBeatHeaders(parseSongTxt(local), parseSongTxt(remote));

  test("a GAP-only change keeps the beats", () => {
    const R = L.replace("#GAP:1000", "#GAP:1200").replace(/#MEDLEY[^\n]*\n/g, "");
    expect(moves(L, R)).toEqual([]);
    const r = classifyUsdbUpdate({ localText: L, remoteText: R });
    expect(r.facts.some((f) => f.code === "beatHeaderRounded" || f.code === "beatHeaderDropped")).toBe(false);
  });

  test("same BPM, beats re-numbered with the notes at the same times: the headers follow", () => {
    const local =
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:40\n#MEDLEYENDBEAT:60\n: 40 4 5 la\n: 60 4 5 x\n: 80 4 5 y\nE\n";
    const R = "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:3000\n: 0 4 5 la\n: 20 4 5 x\n: 40 4 5 y\nE\n";
    expect(moves(local, R)).toEqual([
      { key: "MEDLEYSTARTBEAT", from: "40", to: "0" },
      { key: "MEDLEYENDBEAT", from: "60", to: "20" },
    ]);
  });

  test("a header before all notes of a duet anchors on the earliest note of any voice", () => {
    const local =
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:5\nP1\n: 20 4 5 a\n: 40 4 5 b\nP2\n: 10 4 5 c\n: 30 4 5 d\nE\n";
    const R =
      "#ARTIST:A\n#TITLE:T\n#BPM:600\n#GAP:1000\nP1\n: 60 8 5 a\n: 100 8 5 b\nP2\n: 30 8 5 c\n: 70 8 5 d\nE\n";
    expect(moves(local, R)).toEqual([{ key: "MEDLEYSTARTBEAT", from: "5", to: "20" }]);
  });

  test("the same notes on a doubled grid double the beats", () => {
    const R = "#ARTIST:A\n#TITLE:T\n#BPM:600\n#GAP:1000\n: 0 8 5 la\n: 80 8 5 x\n: 120 8 5 y\nE\n";
    expect(moves(L, R)).toEqual([
      { key: "MEDLEYSTARTBEAT", from: "40", to: "80" },
      { key: "MEDLEYENDBEAT", from: "60", to: "120" },
    ]);
  });

  test("with a new BPM and moved notes the header stays at its note", () => {
    const R = "#ARTIST:A\n#TITLE:T\n#BPM:600\n#GAP:1000\n: 0 8 5 la\n: 100 8 5 x\n: 140 8 5 y\nE\n";
    expect(moves(L, R)).toEqual([
      { key: "MEDLEYSTARTBEAT", from: "40", to: "100" },
      { key: "MEDLEYENDBEAT", from: "60", to: "140" },
    ]);
  });

  test("notes that cannot be paired: scaled by the BPM ratio and reported", () => {
    const R =
      "#ARTIST:A\n#TITLE:T\n#BPM:600\n#GAP:1000\n: 0 8 5 la\n: 50 8 5 new\n: 100 8 5 x\n: 140 8 5 y\nE\n";
    expect(moves(L, R)).toEqual([
      {
        key: "MEDLEYSTARTBEAT",
        from: "40",
        to: "80",
        fact: { code: "beatHeaderRounded", key: "MEDLEYSTARTBEAT", from: "40", to: "80" },
      },
      {
        key: "MEDLEYENDBEAT",
        from: "60",
        to: "120",
        fact: { code: "beatHeaderRounded", key: "MEDLEYENDBEAT", from: "60", to: "120" },
      },
    ]);
  });
});

describe("classifyUsdbUpdate: headers removed on one side", () => {
  const WITH_PREVIEW = [...HEADERS, "#PREVIEWSTART:12.5"];

  test("a header USDB dropped in a grid-only change, stored as the base: not a local edit", () => {
    // First check: base and local have #PREVIEWSTART, USDB dropped it on a new grid.
    const remote = song({ headers: HEADERS, bpm: 656, factor: 2 });
    const first = classifyUsdbUpdate({
      baseText: song({ headers: WITH_PREVIEW }),
      localText: song({ headers: WITH_PREVIEW }),
      remoteText: remote,
    });
    expect(first.category).toBe("gridOnly");
    expect(first.unambiguous).toBe(true);
    // Settled: USDB's version is the base now, the file kept its header.
    const next = classifyUsdbUpdate({
      baseText: remote,
      localText: song({ headers: WITH_PREVIEW }),
      remoteText: song({ headers: [...HEADERS, "#YEAR:2001"], bpm: 656, factor: 2 }),
    });
    expect(next.category).toBe("metadataOnly");
    expect(next.unambiguous).toBe(true);
  });

  test("a header USDB dropped without other changes, stored as the base: not a local edit", () => {
    const remote = song({ headers: HEADERS });
    const first = classifyUsdbUpdate({
      baseText: song({ headers: WITH_PREVIEW }),
      localText: song({ headers: WITH_PREVIEW }),
      remoteText: remote,
    });
    expect(first.category).toBe("identical");
    const next = classifyUsdbUpdate({
      baseText: remote,
      localText: song({ headers: WITH_PREVIEW }),
      remoteText: song({ headers: [...HEADERS, "#YEAR:2001"] }),
    });
    expect(next.category).toBe("metadataOnly");
  });

  test("a musical header only the user added does not stop an unambiguous update, and stays", () => {
    // Neither the base nor USDB has #PREVIEWSTART: the merge keeps it.
    const base = song();
    const local = song({ headers: WITH_PREVIEW });
    const remote = song({ headers: [...HEADERS, "#YEAR:2001"] });
    const r = classifyUsdbUpdate({ baseText: base, localText: local, remoteText: remote });
    expect(r.category).toBe("metadataOnly");
    expect(r.unambiguous).toBe(true);
    const merged = mergeUsdbUpdate(local, remote, undefined, base).text;
    expect(merged).toContain("#PREVIEWSTART:12.5");
    expect(merged).toContain("#YEAR:2001");
  });

  test("a musical header the user changed is still a local edit", () => {
    const r = classifyUsdbUpdate({
      baseText: song({ headers: WITH_PREVIEW }),
      localText: song({ headers: [...HEADERS, "#PREVIEWSTART:30"] }),
      remoteText: song({ headers: [...WITH_PREVIEW, "#YEAR:2001"] }),
    });
    expect(r.category).toBe("localEdited");
  });

  test("a title the user deleted and USDB kept is no error fix", () => {
    const noTitle = ["#ARTIST:Artist", "#GENRE:Pop", "#MP3:song.mp3"];
    const grid = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ headers: noTitle }),
      remoteText: song({ bpm: 656, factor: 2 }),
    });
    expect(grid.category).toBe("gridOnly");
    expect(codes(grid.facts)).not.toContain("errorFixed");
    const year = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ headers: noTitle }),
      remoteText: song({ headers: [...HEADERS, "#YEAR:2001"] }),
    });
    expect(year.category).toBe("metadataOnly");
    expect(codes(year.facts)).toEqual(["metadata"]);
  });

  test("a header the user removed and USDB changed: localHeaderRemoved with USDB's value", () => {
    const r = classifyUsdbUpdate({
      baseText: song(),
      localText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#MP3:song.mp3"] }),
      remoteText: song({ headers: ["#ARTIST:Artist", "#TITLE:Title", "#GENRE:Rock"] }),
    });
    expect(r.category).toBe("localEdited");
    expect(r.facts).toEqual([{ code: "localHeaderRemoved", key: "GENRE", to: "Rock" }]);
  });
});
