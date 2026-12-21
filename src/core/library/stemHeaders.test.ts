import { describe, expect, test } from "bun:test";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stemFileNames, stemState, withStemHeaders } from "./stemHeaders";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder("latin1").decode(b);
const files = { vocals: "a [VOC].mp3", instrumental: "a [INSTR].mp3" };
const run = (b: Uint8Array) => withStemHeaders(b, files);

describe("withStemHeaders", () => {
  test("onlyTwoLinesChange", () => {
    const src = enc("#TITLE:T\n#BPM:120\n: 0 4 0 la\nE\n");
    const out = run(src);
    const ins = enc("#VOCALS:a [VOC].mp3\n#INSTRUMENTAL:a [INSTR].mp3\n");
    const at = enc("#TITLE:T\n#BPM:120\n").length;
    expect(out.length).toBe(src.length + ins.length);
    expect(out.subarray(0, at)).toEqual(src.subarray(0, at));
    expect(out.subarray(at, at + ins.length)).toEqual(ins);
    expect(out.subarray(at + ins.length)).toEqual(src.subarray(at));
  });

  test("keepsCrlfAndBom", () => {
    const src = Uint8Array.from([
      0xef,
      0xbb,
      0xbf,
      ...enc("#TITLE:T\r\n#BPM:120\r\n: 0 4 0 la\r\nE\r\n"),
    ]);
    const out = run(src);
    expect(Array.from(out.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const text = dec(out);
    expect(text).toContain("#VOCALS:a [VOC].mp3\r\n#INSTRUMENTAL:");
    expect(text.replace(/\r\n/g, "")).not.toContain("\n");
  });

  test("replacesDanglingStemHeader", () => {
    const src = enc("#TITLE:T\n#VOCALS:old.mp3\n#BPM:1\n: 0 4 0 la\nE\n");
    const text = dec(run(src));
    expect(text.match(/#VOCALS:/g)?.length).toBe(1);
    expect(text.match(/#INSTRUMENTAL:/g)?.length).toBe(1);
    expect(text).toContain("#VOCALS:a [VOC].mp3\n#INSTRUMENTAL:a [INSTR].mp3\n#BPM:1");
  });

  test("replacesBothInPlace", () => {
    const src = enc("#instrumental:x\n#TITLE:T\n#Vocals:y\n: 0 4 0 la\n");
    const text = dec(run(src));
    expect(text).toBe(
      "#INSTRUMENTAL:a [INSTR].mp3\n#TITLE:T\n#VOCALS:a [VOC].mp3\n: 0 4 0 la\n",
    );
  });

  test("cp1252BecomesUtf8WithBom", () => {
    // Melody Mania guesses a cp1252 file as UTF-8 and then cannot find the
    // audio, so the run saves it as UTF-8 with BOM - as the editor does.
    const src = Uint8Array.from([
      ...enc("#TITLE:K"),
      0xfc,
      ...enc("he\r\n#ENCODING:CP1252\r\n#MP3:Caf"),
      0xe9,
      ...enc(".mp3\r\n: 0 4 0 la\r\nE\r\n"),
    ]);
    const out = run(src);
    expect(Array.from(out.subarray(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder("utf-8", { fatal: true }).decode(out.subarray(3))).toBe(
      "#TITLE:Kühe\r\n#MP3:Café.mp3\r\n#VOCALS:a [VOC].mp3\r\n" +
        "#INSTRUMENTAL:a [INSTR].mp3\r\n: 0 4 0 la\r\nE\r\n",
    );
  });

  test("utf8EncodingHeaderStays", () => {
    const src = enc("#ENCODING:UTF8\n#TITLE:Kühe\n: 0 4 0 la\n");
    expect(new TextDecoder().decode(run(src))).toBe(
      "#ENCODING:UTF8\n#TITLE:Kühe\n#VOCALS:a [VOC].mp3\n#INSTRUMENTAL:a [INSTR].mp3\n: 0 4 0 la\n",
    );
  });
});

describe("stemFileNames", () => {
  test("asciiOnly", () => {
    expect(stemFileNames("Café Müller", "Señor ł").vocals).toBe(
      "Cafe_Mueller_-_Senor_l [Vocals].ogg",
    );
    expect(stemFileNames("日本", "X").instrumental).toMatch(/^[\x20-\x7e]+$/);
  });
});

describe("withStemHeaders at end of file", () => {
  const V = "#VOCALS:a [VOC].mp3";
  const I = "#INSTRUMENTAL:a [INSTR].mp3";
  const out = (s: string) => dec(run(enc(s)));
  test("headerOnlyTrailingLf", () => {
    expect(out("#TITLE:T\n")).toBe(`#TITLE:T\n${V}\n${I}\n`);
  });
  test("headerOnlyTrailingCrlf", () => {
    expect(out("#TITLE:T\r\n")).toBe(`#TITLE:T\r\n${V}\r\n${I}\r\n`);
  });
  test("stemHeaderAsLastTerminatedLine", () => {
    expect(out("#TITLE:T\n#VOCALS:x\n")).toBe(`#TITLE:T\n${V}\n${I}\n`);
    expect(out("#TITLE:T\n#INSTRUMENTAL:x\n")).toBe(
      `#TITLE:T\n${I}\n${V}\n`,
    );
  });
  test("noTrailingNewline", () => {
    expect(out("#TITLE:T")).toBe(`#TITLE:T\n${V}\n${I}`);
  });
  test("emptyFileDoesNotThrowOrLoseBytes", () => {
    expect(out("")).toBe(`${V}\n${I}\n`);
  });
});

describe("stemState", () => {
  const setup = async () => {
    const dir = await mkdtemp(join(tmpdir(), "stem-"));
    await writeFile(join(dir, "v.mp3"), "x");
    return dir;
  };
  test("stemStateDoneWhenAnyStemFileExists", async () => {
    const dir = await setup();
    expect(await stemState(enc("#TITLE:T\n#INSTRUMENTAL:v.mp3\n: 0 4 0 a\n"), dir)).toBe("done");
    expect(await stemState(enc("#vocals:v.mp3\n#INSTRUMENTAL:no.mp3\n: 0 4 0 a\n"), dir)).toBe("done");
  });
  test("stemStateOpenWhenDanglingOrMissing", async () => {
    const dir = await setup();
    expect(await stemState(enc("#VOCALS:no.mp3\n#INSTRUMENTAL:no2.mp3\n: 0 4 0 a\n"), dir)).toBe("open");
    expect(await stemState(enc("#TITLE:T\n: 0 4 0 a\n"), dir)).toBe("open");
    expect(await stemState(enc("#VOCALS:..\\x.mp3\n: 0 4 0 a\n"), dir)).toBe("open");
  });
});
