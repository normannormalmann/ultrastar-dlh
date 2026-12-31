import { describe, expect, it, test } from "bun:test";
import { mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { serializeFile } from "../storage/atomicFile.ts";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyHeader,
  applyVideoGap,
  categorizeRepairError,
  parseTxtHeaders,
  withLinkVideoGap,
  writeLinkVideoGap,
} from "./repairSongs.ts";

test("parses ARTIST and TITLE headers", () => {
  const content = "#ARTIST:ABBA\n#TITLE:Waterloo\n#MP3:song.mp3\n: 0 4 0 Wa";
  expect(parseTxtHeaders(content)).toEqual({
    artist: "ABBA",
    title: "Waterloo",
  });
});

test("uppercases header keys (lowercase headers in file)", () => {
  const content = "#artist:Nena\n#title:99 Luftballons";
  expect(parseTxtHeaders(content)).toEqual({
    artist: "Nena",
    title: "99 Luftballons",
  });
});

test("handles CRLF line endings and surrounding whitespace", () => {
  const content = "#ARTIST:Falco\r\n#TITLE:Rock Me Amadeus\r\n";
  expect(parseTxtHeaders(content)).toEqual({
    artist: "Falco",
    title: "Rock Me Amadeus",
  });
});

test("returns empty object when headers are missing", () => {
  expect(parseTxtHeaders("no headers here")).toEqual({});
});

test("parses extended metadata headers", () => {
  const content = [
    "#ARTIST:ABBA",
    "#TITLE:Waterloo",
    "#LANGUAGE:English",
    "#GENRE:Pop",
    "#EDITION:SingStar",
    "#CREATOR:someone",
    "#YEAR:1974",
    "#BPM:294,5",
    ": 0 4 0 Wa",
  ].join("\n");
  expect(parseTxtHeaders(content)).toEqual({
    artist: "ABBA",
    title: "Waterloo",
    language: "English",
    genre: "Pop",
    edition: "SingStar",
    creator: "someone",
    year: 1974,
    bpm: 294.5,
  });
});

test("ignores invalid numbers and stops at the note block", () => {
  const content = "#ARTIST:X\n#YEAR:unknown\n: 0 4 0 La\n#GENRE:Pop";
  expect(parseTxtHeaders(content)).toEqual({ artist: "X" });
});

test("applyVideoGap replaces existing #VIDEOGAP line", () => {
  const txt = "#ARTIST:X\n#VIDEOGAP:10.0\n#BPM:120\n: 0 4 0 La\n";
  expect(applyVideoGap(txt, "37.5")).toBe(
    "#ARTIST:X\n#VIDEOGAP:37.5\n#BPM:120\n: 0 4 0 La\n",
  );
});

test("applyHeader copes with a BOM before the first header", () => {
  const bom = String.fromCharCode(0xfeff);
  expect(applyHeader(`${bom}#GENRE:Alt\n#BPM:300\n`, "GENRE", "Pop")).toBe(
    `${bom}#GENRE:Pop\n#BPM:300\n`,
  );
  expect(applyHeader(`${bom}#TITLE:x\n#BPM:300\n`, "GENRE", "Pop")).toBe(
    `${bom}#TITLE:x\n#GENRE:Pop\n#BPM:300\n`,
  );
});

test("applyVideoGap inserts after first header when absent", () => {
  const txt = "#ARTIST:X\n#TITLE:Y\n#BPM:120\n: 0 4 0 La\n";
  expect(applyVideoGap(txt, "37.5")).toBe(
    "#ARTIST:X\n#VIDEOGAP:37.5\n#TITLE:Y\n#BPM:120\n: 0 4 0 La\n",
  );
});

test("applyVideoGap preserves CRLF line endings on insert", () => {
  const txt = "#ARTIST:X\r\n#TITLE:Y\r\n: 0 4 0 La\r\n";
  const out = applyVideoGap(txt, "37.5");
  expect(out).toBe("#ARTIST:X\r\n#VIDEOGAP:37.5\r\n#TITLE:Y\r\n: 0 4 0 La\r\n");
});

test("applyHeader replaces and inserts arbitrary headers", () => {
  const txt = "#ARTIST:X\n#GENRE:Old\n: 0 4 0 La\n";
  expect(applyHeader(txt, "GENRE", "Pop")).toBe(
    "#ARTIST:X\n#GENRE:Pop\n: 0 4 0 La\n",
  );
  const noGenre = "#ARTIST:X\r\n: 0 4 0 La\r\n";
  expect(applyHeader(noGenre, "GENRE", "Pop")).toBe(
    "#ARTIST:X\r\n#GENRE:Pop\r\n: 0 4 0 La\r\n",
  );
});

describe("categorizeRepairError", () => {
  const typ = (nachricht: string): string =>
    categorizeRepairError(new Error(nachricht)).type;

  it("names YouTube's bot protection instead of shrugging", () => {
    // The single most common repair failure, and the one with an actual
    // remedy: pick a signed-in browser and close it.
    expect(
      typ(
        "YouTube bot protection blocked the download. Please ensure you are logged into YouTube.",
      ),
    ).toBe("bot_protection");
    expect(typ("ERROR: Sign in to confirm you are not a bot")).toBe(
      "bot_protection",
    );
  });

  it("separates a dead video from a missing link", () => {
    // Different remedies: one is gone for good, the other may be findable.
    expect(typ("ERROR: Video unavailable")).toBe("video_unavailable");
    expect(typ("ERROR: Private video")).toBe("video_unavailable");
    expect(typ("No video link found")).toBe("no_link");
  });

  it("keeps the transport failures apart", () => {
    expect(typ("getaddrinfo ENOTFOUND youtube.com")).toBe("network_error");
    expect(typ("HTTP 429 Too Many Requests")).toBe("rate_limit");
    expect(typ("US_ERR:jsRuntimeMissing")).toBe("js_runtime");
    expect(typ("HTTP 401 Unauthorized")).toBe("auth_error");
  });

  it("falls back to unknown rather than guessing", () => {
    expect(typ("yt-dlp exited with code 1")).toBe("unknown");
  });
});

describe("withLinkVideoGap", () => {
  const head = (gap: string, offset: string) =>
    `#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:${gap}\n${offset}#MP3:video.mp4\n#VIDEO:video.mp4\n: 0 1 1 x\nE\n`;

  it("folds the link offset into an unmarked song", () => {
    expect(withLinkVideoGap(head("1000", ""), "2")).toBe(
      head("3000", "").replace("#ARTIST:A\n", "#ARTIST:A\n#DLHVIDEOGAP:2\n"),
    );
  });

  it("replaces an unfolded #VIDEOGAP and folds it", () => {
    expect(withLinkVideoGap(head("1000", "#VIDEOGAP:1\n"), "2")).toBe(
      head("3000", "#DLHVIDEOGAP:2\n"),
    );
  });

  it("leaves a song alone whose marker matches the link", () => {
    const marked = head("3000", "#DLHVIDEOGAP:2\n");
    expect(withLinkVideoGap(marked, "2")).toBe(marked);
    expect(withLinkVideoGap(marked, "2,0")).toBe(marked);
  });

  it("swaps a different marked offset for the link's", () => {
    expect(withLinkVideoGap(head("3000", "#DLHVIDEOGAP:2\n"), "0.5")).toBe(
      head("1500", "#DLHVIDEOGAP:0.5\n"),
    );
  });

  it("leaves a marked song alone when the link offset is not a number", () => {
    const marked = head("3000", "#DLHVIDEOGAP:2\n");
    expect(withLinkVideoGap(marked, "abc")).toBe(marked);
  });

  it("keeps an unshifted #VIDEOGAP when the video starts too late", () => {
    expect(withLinkVideoGap(head("1000", ""), "-2")).toBe(
      head("1000", "").replace("#ARTIST:A\n", "#ARTIST:A\n#VIDEOGAP:-2\n"),
    );
    expect(withLinkVideoGap(head("3000", "#DLHVIDEOGAP:2\n"), "-2")).toBe(
      head("1000", "#VIDEOGAP:-2\n"),
    );
  });
});

test("writeLinkVideoGap keeps a Windows-1252 file in Windows-1252", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repair-videogap-"));
  try {
    const file = join(dir, "song.txt");
    const text = (gap: string, offset: string) =>
      `#ARTIST:A\r\n#TITLE:T\u00e4\r\n#BPM:300\r\n#GAP:${gap}\r\n${offset}#MP3:video.mp4\r\n#VIDEO:video.mp4\r\nE\r\n`;
    await writeFile(file, Buffer.from(text("1000", "#VIDEOGAP:1\r\n"), "latin1"));

    await writeLinkVideoGap(dir, "2");

    expect(
      (await readFile(file)).equals(Buffer.from(text("3000", "#DLHVIDEOGAP:2\r\n"), "latin1")),
    ).toBe(true);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("writeLinkVideoGap waits for another song.txt writer and keeps its text", async () => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), "repair-videogap-lock-")));
  try {
    const file = join(dir, "song.txt");
    const text = (gap: string, offset: string) =>
      `#ARTIST:A\n#TITLE:T\n#BPM:300\n#GAP:${gap}\n${offset}#MP3:video.mp4\n#VIDEO:video.mp4\nE\n`;
    await writeFile(file, text("1000", "#VIDEOGAP:1\n"));
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Another writer (an editor save, say) holds the lock and changes GAP.
    const other = serializeFile(file, async () => {
      await held;
      await writeFile(file, text("5000", "#VIDEOGAP:1\n"));
    });
    const repair = writeLinkVideoGap(dir, "2");
    await new Promise((resolve) => setTimeout(resolve, 20));
    release();
    await Promise.all([other, repair]);

    expect(await readFile(file, "utf8")).toBe(text("7000", "#DLHVIDEOGAP:2\n"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("writeLinkVideoGap patches a song file by any name in place (#56)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "repair-videogap-named-"));
  try {
    const file = join(dir, "A - T.txt");
    const text = (gap: string, offset: string) =>
      `#ARTIST:A\r\n#TITLE:T\r\n#BPM:300\r\n#GAP:${gap}\r\n${offset}#MP3:video.mp4\r\n#VIDEO:video.mp4\r\n: 0 4 5 x\r\nE\r\n`;
    await writeFile(file, text("1000", "#VIDEOGAP:1\r\n"));

    await writeLinkVideoGap(dir, "2");

    expect(await readFile(file, "utf8")).toBe(text("3000", "#DLHVIDEOGAP:2\r\n"));
    expect(await readdir(dir)).toEqual(["A - T.txt"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
