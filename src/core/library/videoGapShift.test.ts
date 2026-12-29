import { describe, expect, test } from "bun:test";
import { codedMessage } from "../codedError.ts";
import { LOCAL_HEADERS } from "./songHeaders.ts";
import {
  applyVideoGapShift,
  pendingVideoGap,
  removeVideoGapShift,
  SHIFT_HEADER,
} from "./videoGapShift.ts";

const song = (headers: string[], eol = "\n") =>
  [...headers, ": 0 4 60 Ha", "- 8", ": 10 4 62 va", "E", ""].join(eol);

const havana = [
  "#TITLE:Havana",
  "#ARTIST:Camila Cabello",
  "#MP3:video.mp4",
  "#VIDEO:video.mp4",
  "#VIDEOGAP:148.2",
  "#BPM:210",
  "#GAP:9800",
];

const roundTrip = (text: string, seconds: number) => {
  const applied = applyVideoGapShift(text, seconds);
  expect(removeVideoGapShift(applied)).toEqual({ text, seconds });
  return applied;
};

const tooEarly = codedMessage("usdbVideoStartsLate");
const unsupported = codedMessage("usdbShiftUnsupported");

describe("applyVideoGapShift", () => {
  test("folds the offset into GAP and puts the marker where VIDEOGAP was", () => {
    const expected = [...havana];
    expected[4] = "#DLHVIDEOGAP:148.2";
    expected[6] = "#GAP:158000";
    expect(roundTrip(song(havana), 148.2)).toBe(song(expected));
  });

  test("second library case", () => {
    const text = song(["#VIDEOGAP:37.5", "#GAP:14680"]);
    expect(roundTrip(text, 37.5)).toContain("#GAP:52180\n");
  });

  test("shifts START, END and PREVIEWSTART in their own units", () => {
    const text = song([
      "#VIDEOGAP:148.2",
      "#GAP:9800",
      "#START:12",
      "#END:200000",
      "#PREVIEWSTART:45.35",
      "#MEDLEYSTARTBEAT:100",
      "#MEDLEYENDBEAT:400",
    ]);
    expect(roundTrip(text, 148.2)).toBe(
      song([
        "#DLHVIDEOGAP:148.2",
        "#GAP:158000",
        "#START:160.2",
        "#END:348200",
        "#PREVIEWSTART:193.55",
        "#MEDLEYSTARTBEAT:100",
        "#MEDLEYENDBEAT:400",
      ]),
    );
  });

  test("negative offset", () => {
    const text = song(["#VIDEOGAP:-2.5", "#GAP:9800"]);
    expect(roundTrip(text, -2.5)).toContain("#GAP:7300\n");
  });

  test("refuses when GAP would become negative", () => {
    const text = song(["#VIDEOGAP:-10", "#GAP:9800"]);
    expect(() => applyVideoGapShift(text, -10)).toThrow(tooEarly);
  });

  test("keeps CRLF, a BOM, header order and spacing", () => {
    const text = `\uFEFF${song(["#VIDEOGAP: 37.5", "#GAP: 14680 "], "\r\n")}`;
    expect(roundTrip(text, 37.5)).toBe(
      `\uFEFF${song(["#DLHVIDEOGAP: 37.5", "#GAP: 52180 "], "\r\n")}`,
    );
  });

  test("decimal comma survives, also when the result is whole", () => {
    const text = song([
      "#BPM:312,5",
      "#VIDEOGAP:0,5",
      "#GAP:9800,5",
      "#START:1,5",
    ]);
    expect(roundTrip(text, 0.5)).toBe(
      song(["#BPM:312,5", "#DLHVIDEOGAP:0,5", "#GAP:10300,5", "#START:2"]),
    );
  });

  test("leaves missing headers missing", () => {
    const applied = roundTrip(song(["#VIDEOGAP:5", "#GAP:0"]), 5);
    expect(applied).not.toMatch(/#(START|END|PREVIEWSTART):/);
  });

  test("works on a file without VIDEOGAP and restores one on removal", () => {
    const applied = applyVideoGapShift(song(["#GAP:100", "#BPM:200"]), 1.5);
    expect(applied).toBe(
      song(["#GAP:1600", "#DLHVIDEOGAP:1.5", "#BPM:200"]),
    );
    expect(removeVideoGapShift(applied).text).toBe(
      song(["#GAP:100", "#VIDEOGAP:1.5", "#BPM:200"]),
    );
  });

  test("zero changes nothing", () => {
    const text = song(havana);
    expect(applyVideoGapShift(text, 0)).toBe(text);
  });

  test.each([
    ["no GAP", ["#VIDEOGAP:5"]],
    ["GAP that is no number", ["#VIDEOGAP:5", "#GAP:abc"]],
    ["number that cannot be restored", ["#VIDEOGAP:5", "#GAP:9800.50"]],
    ["already shifted", ["#DLHVIDEOGAP:5", "#GAP:9800"]],
    ["two VIDEOGAP lines", ["#VIDEOGAP:5", "#VIDEOGAP:5", "#GAP:1"]],
    ["unusual VIDEOGAP spelling", ["#VideoGap:5", "#GAP:1"]],
  ])("refuses: %s", (_name, headers) => {
    expect(() => applyVideoGapShift(song(headers), 5)).toThrow(unsupported);
  });
});

describe("review fixes", () => {
  test("a negative original GAP round-trips", () => {
    const text = song(["#VIDEOGAP:1", "#GAP:-500"]);
    expect(roundTrip(text, 1)).toContain("#GAP:500\n");
  });

  test("removal works after GAP was lowered below the offset", () => {
    const applied = applyVideoGapShift(song(havana), 148.2);
    const lowered = applied.replace("#GAP:158000", "#GAP:1000");
    expect(removeVideoGapShift(lowered).text).toContain("#GAP:-147200\n");
  });

  test("removal refuses another VIDEOGAP with a different value", () => {
    const text = song(["#DLHVIDEOGAP:5", "#VIDEOGAP:7", "#GAP:5000"]);
    expect(() => removeVideoGapShift(text)).toThrow(unsupported);
  });

  test("removal merges another VIDEOGAP with the same value", () => {
    const text = song(["#DLHVIDEOGAP:5", "#VIDEOGAP:5,0", "#GAP:5000"]);
    expect(removeVideoGapShift(text).text).toBe(
      song(["#VIDEOGAP:5", "#GAP:0"]),
    );
  });

  test.each(["7", "0", "x"])(
    "apply refuses a file VIDEOGAP of %s for an offset of 5",
    (value) => {
      const text = song([`#VIDEOGAP:${value}`, "#GAP:9800"]);
      expect(() => applyVideoGapShift(text, 5)).toThrow(unsupported);
    },
  );
});

describe("removeVideoGapShift", () => {
  test("without marker the text is untouched", () => {
    const text = song(havana);
    expect(removeVideoGapShift(text)).toEqual({ text, seconds: null });
  });
});

describe("pendingVideoGap", () => {
  const base = (mp3: string, video: string, gap: string) =>
    song([`#MP3:${mp3}`, `#VIDEO:${video}`, `#VIDEOGAP:${gap}`, "#GAP:1"]);

  test("returns the offset when audio and picture share one file", () => {
    expect(pendingVideoGap(song(havana))).toBe(148.2);
    expect(pendingVideoGap(base("Video.MP4", "video.mp4", "37,5"))).toBe(37.5);
  });

  test("null for separate files, zero, junk and an existing marker", () => {
    expect(pendingVideoGap(base("song.mp3", "video.mp4", "5"))).toBeNull();
    expect(pendingVideoGap(base("v.mp4", "v.mp4", "0"))).toBeNull();
    expect(pendingVideoGap(base("v.mp4", "v.mp4", "x"))).toBeNull();
    expect(pendingVideoGap(applyVideoGapShift(song(havana), 148.2))).toBeNull();
    expect(pendingVideoGap(song(["#VIDEOGAP:5", "#GAP:1"]))).toBeNull();
  });
});

test("the marker is a local header", () => {
  expect(LOCAL_HEADERS.has(SHIFT_HEADER)).toBe(true);
});
