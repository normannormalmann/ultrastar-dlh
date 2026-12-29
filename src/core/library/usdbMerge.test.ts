import { describe, expect, test } from "bun:test";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
import { applyVideoGapShift } from "./videoGapShift.ts";
import { mergeUsdbUpdate } from "./usdbMerge.ts";

const lines = (...l: string[]) => `${l.join("\n")}\n`;

const local = lines(
  "#TITLE:Old title",
  "#ARTIST:Artist",
  "#MP3:local.mp3",
  "#AUDIO:local.ogg",
  "#VIDEO:local.mp4",
  "#VIDEOGAP:1,5",
  "#COVER:cover.jpg",
  "#VOCALS:vocals.ogg",
  "#INSTRUMENTAL:instrumental.ogg",
  "#BPM:100",
  "#GAP:500",
  "#PREVIEWSTART:12.3",
  "#MEDLEYSTARTBEAT:4",
  "#P1:Alice",
  "#P2:Bob",
  "#MyTag:keep me",
  "P1",
  ": 0 4 1 old",
  "P2",
  ": 0 4 1 old",
  "E",
  "a note after the end",
);

const remote = lines(
  "#TITLE:New title",
  "#ARTIST:Artist",
  "#MP3:remote.mp3",
  "#VIDEO:v=abc",
  "#COVER:remote.jpg",
  "#BPM:200",
  "#GAP:700",
  "P1",
  ": 0 4 3 new",
  "P2",
  ": 8 4 5 two",
  "E",
);

describe("mergeUsdbUpdate", () => {
  test("takes notes and headers from USDB", () => {
    const song = parseSongTxt(mergeUsdbUpdate(local, remote).text);
    expect(headerValue(song, "TITLE")).toBe("New title");
    expect(headerValue(song, "BPM")).toBe("200");
    expect(headerValue(song, "GAP")).toBe("700");
    expect(song.tracks.map((t) => t.notes[0]?.syllable)).toEqual([
      "new",
      "two",
    ]);
  });

  test("keeps local headers USDB lacks, in order, and the trailer", () => {
    const { text, removedLocalHeaders } = mergeUsdbUpdate(local, remote);
    const keys = parseSongTxt(text).headers.map((h) => h.key);
    expect(keys.slice(0, 4)).toEqual(["TITLE", "ARTIST", "BPM", "GAP"]);
    expect(keys.slice(4)).toEqual([
      "MP3",
      "AUDIO",
      "VIDEO",
      "VIDEOGAP",
      "COVER",
      "VOCALS",
      "INSTRUMENTAL",
      "PREVIEWSTART",
      "MEDLEYSTARTBEAT",
      "P1",
      "P2",
      "MyTag",
    ]);
    expect(text).toContain("#MyTag:keep me\n");
    expect(text.endsWith("E\na note after the end\n")).toBe(true);
    expect(removedLocalHeaders).toEqual([]);
  });

  test("local media headers win over USDB", () => {
    const song = parseSongTxt(mergeUsdbUpdate(local, remote).text);
    expect(headerValue(song, "MP3")).toBe("local.mp3");
    expect(headerValue(song, "VIDEO")).toBe("local.mp4");
    expect(headerValue(song, "COVER")).toBe("cover.jpg");
  });

  test("new media replaces the audio headers and folds its VIDEOGAP in", () => {
    const song = parseSongTxt(
      mergeUsdbUpdate(local, remote, { file: "new.mp4", videoGap: "3" }).text,
    );
    expect(headerValue(song, "MP3")).toBe("new.mp4");
    expect(headerValue(song, "VIDEO")).toBe("new.mp4");
    expect(headerValue(song, "DLHVIDEOGAP")).toBe("3");
    expect(headerValue(song, "GAP")).toBe("3700");
    expect(headerValue(song, "VIDEOGAP")).toBeUndefined();
    for (const key of ["AUDIO", "VOCALS", "INSTRUMENTAL"])
      expect(headerValue(song, key)).toBeUndefined();
  });

  test("new media without VIDEOGAP removes the old one", () => {
    const { text } = mergeUsdbUpdate(local, remote, { file: "new.mp4" });
    expect(headerValue(parseSongTxt(text), "VIDEOGAP")).toBeUndefined();
  });

  test("keeps the local line ending", () => {
    const { text } = mergeUsdbUpdate(local.replace(/\n/g, "\r\n"), remote);
    expect(text.split("\r\n").length).toBeGreaterThan(5);
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });

  test("matches header keys case-insensitively and keeps the local ENCODING", () => {
    const { text } = mergeUsdbUpdate(
      lines("#Title:Old", "#Encoding:CP1252", "#BPM:100", ": 0 1 1 a", "E"),
      lines("#TITLE:New", "#ENCODING:UTF8", "#BPM:100", ": 0 1 1 a", "E"),
    );
    expect(text).toBe(
      lines("#TITLE:New", "#BPM:100", "#Encoding:CP1252", ": 0 1 1 a", "E"),
    );
  });

  test("keeps the local RELATIVE format consistent with its header", () => {
    const notes = ["- 8", ": 8 4 1 b", "E"];
    const { text } = mergeUsdbUpdate(
      lines("#BPM:100", "#RELATIVE:YES", ": 0 4 1 a", "E"),
      lines("#BPM:100", ": 0 4 1 a", ...notes),
    );
    expect(text).toContain("#RELATIVE:YES");
    expect(parseSongTxt(text).tracks[0]?.notes.map((n) => n.beat)).toEqual([
      0, 8,
    ]);
  });

  test("reports local headers that USDB explicitly empties", () => {
    const { removedLocalHeaders } = mergeUsdbUpdate(
      lines("#BPM:100", "#GENRE:Pop", "#YEAR:1999", ": 0 1 1 a", "E"),
      lines("#BPM:100", "#GENRE:", ": 0 1 1 a", "E"),
    );
    expect(removedLocalHeaders).toEqual(["GENRE"]);
  });
});

describe("mergeUsdbUpdate against the stored USDB version", () => {
  const usdbBase = lines("#TITLE:Title", "#ARTIST:Artist", "#GENRE:Pop", "#YEAR:1999", "#BPM:100", ": 0 4 1 a", "E");
  const edited = lines("#TITLE:Title", "#ARTIST:Artist", "#GENRE:Schlager", "#YEAR:1999", "#MP3:a.mp3", "#BPM:100", ": 0 4 1 a", "E");
  const head = (text: string, key: string) => headerValue(parseSongTxt(text), key);

  test("keeps a GENRE the user changed when USDB changed only notes", () => {
    const usdb = usdbBase.replace(": 0 4 1 a", ": 0 4 3 b");
    const { text } = mergeUsdbUpdate(edited, usdb, undefined, usdbBase);
    expect(head(text, "GENRE")).toBe("Schlager");
    expect(parseSongTxt(text).tracks[0]?.notes[0]?.syllable).toBe("b");
    // In place, not moved behind the USDB headers.
    expect(parseSongTxt(text).headers.map((h) => h.key).slice(0, 4)).toEqual(["TITLE", "ARTIST", "GENRE", "YEAR"]);
  });

  test("takes a header USDB changed when the user did not", () => {
    const usdb = usdbBase.replace("#YEAR:1999", "#YEAR:2001");
    const { text } = mergeUsdbUpdate(edited, usdb, undefined, usdbBase);
    expect(head(text, "YEAR")).toBe("2001");
    expect(head(text, "GENRE")).toBe("Schlager");
  });

  test("keeps a GENRE the user deleted and does not report it as removed", () => {
    const deleted = edited.replace("#GENRE:Schlager\n", "");
    const usdb = usdbBase.replace(": 0 4 1 a", ": 0 4 3 b");
    const { text, removedLocalHeaders } = mergeUsdbUpdate(deleted, usdb, undefined, usdbBase);
    expect(head(text, "GENRE")).toBeUndefined();
    expect(removedLocalHeaders).toEqual([]);
  });

  test("a header both sides changed takes USDB's value: the user chose to apply", () => {
    const usdb = usdbBase.replace("#GENRE:Pop", "#GENRE:Rock");
    const { text } = mergeUsdbUpdate(edited, usdb, undefined, usdbBase);
    expect(head(text, "GENRE")).toBe("Rock");
  });

  test("without a base USDB's metadata wins, as before", () => {
    const usdb = usdbBase.replace(": 0 4 1 a", ": 0 4 3 b");
    const { text } = mergeUsdbUpdate(edited, usdb);
    expect(head(text, "GENRE")).toBe("Pop");
  });

  test("musical headers still come from USDB", () => {
    const local = edited.replace("#BPM:100", "#BPM:150");
    const { text } = mergeUsdbUpdate(local, usdbBase, undefined, usdbBase);
    expect(head(text, "BPM")).toBe("100");
  });
});

describe("mergeUsdbUpdate with a folded video offset", () => {
  const base = lines(
    "#TITLE:Title",
    "#ARTIST:Artist",
    "#GENRE:Pop",
    "#MP3:song.mp4",
    "#VIDEO:song.mp4",
    "#VIDEOGAP:148,2",
    "#BPM:200",
    "#GAP:9800",
    ": 0 4 1 a",
    "E",
  );
  const shifted = applyVideoGapShift(base, 148.2);
  const usdb = lines(
    "#TITLE:Title",
    "#ARTIST:Artist",
    "#GENRE:Rock",
    "#BPM:200",
    "#GAP:9800",
    ": 0 4 1 a",
    "E",
  );
  const head = (text: string, key: string) =>
    headerValue(parseSongTxt(text), key);

  test("keeps the shift on a metadata update", () => {
    const { text } = mergeUsdbUpdate(shifted, usdb);
    expect(head(text, "GENRE")).toBe("Rock");
    expect(head(text, "GAP")).toBe("158000");
    expect(head(text, "DLHVIDEOGAP")).toBe("148,2");
    expect(head(text, "VIDEOGAP")).toBeUndefined();
  });

  test("keeps the shift and a GENRE edited since the base", () => {
    const local = applyVideoGapShift(base.replace("#GENRE:Pop", "#GENRE:Schlager"), 148.2);
    const stored = usdb.replace("#GENRE:Rock", "#GENRE:Pop");
    const { text } = mergeUsdbUpdate(local, stored.replace(": 0 4 1 a", ": 0 4 2 b"), undefined, stored);
    expect(head(text, "GENRE")).toBe("Schlager");
    expect(head(text, "GAP")).toBe("158000");
    expect(head(text, "DLHVIDEOGAP")).toBe("148,2");
  });

  test("a text-only timing update keeps the offset of the media in the folder", () => {
    const { text } = mergeUsdbUpdate(shifted, usdb.replace("#GAP:9800", "#GAP:9900"));
    expect(head(text, "GAP")).toBe("158100");
    expect(head(text, "DLHVIDEOGAP")).toBe("148,2");
  });

  test("folds the offset of new media into the timeline", () => {
    const { text } = mergeUsdbUpdate(shifted, usdb, {
      file: "new.mp4",
      videoGap: "10",
    });
    expect(head(text, "DLHVIDEOGAP")).toBe("10");
    expect(head(text, "GAP")).toBe("19800");
    expect(head(text, "VIDEOGAP")).toBeUndefined();
  });

  test("new media without offset leaves the USDB timeline", () => {
    const { text } = mergeUsdbUpdate(shifted, usdb, { file: "new.mp4" });
    expect(head(text, "GAP")).toBe("9800");
    expect(head(text, "DLHVIDEOGAP")).toBeUndefined();
    expect(head(text, "VIDEOGAP")).toBeUndefined();
  });

  test("folds a new offset into a song that had none", () => {
    const { text } = mergeUsdbUpdate(
      base.replace("#VIDEOGAP:148,2\n", "#VideoGap:3\n"),
      usdb,
      { file: "new.mp4", videoGap: "148,2" },
    );
    expect(head(text, "DLHVIDEOGAP")).toBe("148,2");
    expect(head(text, "GAP")).toBe("158000");
    expect(head(text, "VIDEOGAP")).toBeUndefined();
  });

  test("refuses new media whose video starts too late", () => {
    expect(() =>
      mergeUsdbUpdate(shifted, usdb, { file: "new.mp4", videoGap: "-10" }),
    ).toThrow("usdbVideoStartsLate");
  });

  test("leaves a pending offset of an unshifted song alone", () => {
    const { text } = mergeUsdbUpdate(base, usdb);
    expect(head(text, "GAP")).toBe("9800");
    expect(head(text, "VIDEOGAP")).toBe("148,2");
    expect(head(text, "DLHVIDEOGAP")).toBeUndefined();
  });
});

describe("mergeUsdbUpdate moves local-only beat headers to the new grid", () => {
  test("MEDLEYSTARTBEAT follows a doubled BPM", () => {
    const { text } = mergeUsdbUpdate(
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:40\n#MEDLEYENDBEAT:44\n: 0 4 5 la\n: 40 4 5 x\nE\n",
      "#ARTIST:A\n#TITLE:T\n#YEAR:1999\n#BPM:600\n#GAP:1000\n: 0 8 5 la\n: 80 8 5 x\nE\n",
    );
    expect(text).toContain("#MEDLEYSTARTBEAT:80\n");
    expect(text).toContain("#MEDLEYENDBEAT:88\n");
    expect(text).toContain("#BPM:600\n");
  });

  test("a GAP change keeps the beat (the notes keep theirs); outside the song it goes", () => {
    const { text } = mergeUsdbUpdate(
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1000\n#MEDLEYSTARTBEAT:40\n#MEDLEYENDBEAT:400\n: 0 4 5 la\n: 40 4 5 x\nE\n",
      "#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:1200\n: 0 4 5 la\n: 40 4 5 x\nE\n",
    );
    expect(text).toContain("#MEDLEYSTARTBEAT:40\n");
    expect(text).not.toContain("MEDLEYENDBEAT");
  });
});
