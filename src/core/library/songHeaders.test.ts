import { expect, test } from "bun:test";
import { headerBlock } from "./songHeaders.ts";

test("headerBlock reads the header block only, keys upper case", () => {
  const text = "\uFEFF#title:Song\r\n#MP3: a.mp3\n#NOCOLON\n\n#Cover:c.jpg\n: 0 1 0 la\n#VIDEO:late.mp4\n";
  expect(headerBlock(text)).toEqual([
    { key: "TITLE", value: "Song" },
    { key: "MP3", value: " a.mp3" },
    { key: "COVER", value: "c.jpg" },
  ]);
});
