import { describe, expect, test } from "bun:test";
import { headerValue, parseSongTxt } from "../edit/songTxt.ts";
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

  test("new media replaces the audio headers and sets VIDEOGAP", () => {
    const song = parseSongTxt(
      mergeUsdbUpdate(local, remote, { file: "new.mp4", videoGap: "3" }).text,
    );
    expect(headerValue(song, "MP3")).toBe("new.mp4");
    expect(headerValue(song, "VIDEO")).toBe("new.mp4");
    expect(headerValue(song, "VIDEOGAP")).toBe("3");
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

  test("matches header keys case-insensitively and drops ENCODING", () => {
    const { text } = mergeUsdbUpdate(
      lines("#Title:Old", "#Encoding:CP1252", "#BPM:100", ": 0 1 1 a", "E"),
      lines("#TITLE:New", "#ENCODING:UTF8", "#BPM:100", ": 0 1 1 a", "E"),
    );
    expect(text).toBe(
      lines("#TITLE:New", "#BPM:100", ": 0 1 1 a", "E"),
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
