import { describe, expect, test } from "bun:test";
import {
  header,
  isDuet,
  languageCode,
  playedSongs,
  songKey,
} from "./buildPlayedCorpus.ts";

describe("playedSongs", () => {
  const database = {
    LocalStatistics: {
      a: { TimesFinished: 0, SongArtist: "A", SongTitle: "never finished" },
      b: { TimesFinished: 1, SongArtist: "B", SongTitle: "once" },
      c: { TimesFinished: 4, SongArtist: "C", SongTitle: "often" },
      d: { TimesFinished: 2, SongTitle: "no artist" },
    },
  };
  test("keeps finished songs with a name, most played first", () => {
    expect(playedSongs(database, 1)).toEqual([
      { artist: "C", title: "often", finished: 4 },
      { artist: "B", title: "once", finished: 1 },
    ]);
  });
  test("the threshold is the number of finished plays", () => {
    expect(playedSongs(database, 2).map((p) => p.title)).toEqual(["often"]);
    expect(playedSongs({}, 1)).toEqual([]);
  });
});

describe("songKey", () => {
  test("case, accents and punctuation do not count", () => {
    expect(songKey("Die Ärzte", "Schrei nach Liebe!")).toBe(
      songKey("die arzte", "schrei  nach liebe"),
    );
    expect(songKey("AC/DC", "T.N.T.")).toBe(songKey("ac dc", "t n t"));
  });
  test("artist and title stay apart", () => {
    expect(songKey("a b", "c")).not.toBe(songKey("a", "b c"));
  });
});

describe("languageCode", () => {
  test("maps the USDB spelling and a bare code, whatever the case", () => {
    expect(languageCode("German")).toBe("de");
    expect(languageCode(" english ")).toBe("en");
    expect(languageCode("es")).toBe("es");
  });
  test("a language without a model, or none at all, is null", () => {
    expect(languageCode("Klingon")).toBeNull();
    expect(languageCode(null)).toBeNull();
  });
});

describe("song file checks", () => {
  const txt = "#ARTIST:X\r\n#TITLE: Y \r\n#BPM:300\r\n: 0 4 5 la \r\nE\r\n";
  test("header reads a trimmed value, null when missing or empty", () => {
    expect(header(txt, "TITLE")).toBe("Y");
    expect(header(txt, "LANGUAGE")).toBeNull();
  });
  test("a duet is a file with player markers", () => {
    expect(isDuet(txt)).toBe(false);
    expect(isDuet(`${txt}P1\n: 0 4 5 la\nP 2\n: 8 4 5 la\n`)).toBe(true);
  });
});
