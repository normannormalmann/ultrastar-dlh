import { sanitizeForPath } from "../download/naming.ts";
import { decodeSongBytes } from "../edit/songFile.ts";
import { safeSongFile } from "./inspect.ts";

export type StemFiles = { vocals: string; instrumental: string }; // bare file names
export type StemState = "done" | "open";

/**
 * The agreed stem names: "<Artist> - <Title> [Vocals].ogg" and
 * "… [Instrumental].ogg", sanitized like folder names. n > 1 adds " (n)" to
 * both, for when a name is already taken. Shared by the library run and the
 * creation packager so both produce the same files.
 */
export const stemFileNames = (
  artist: string,
  title: string,
  n = 1,
): StemFiles => {
  const base = sanitizeForPath(`${artist} - ${title}`);
  const suffix = n === 1 ? "" : ` (${n})`;
  return {
    vocals: `${base}${suffix} [Vocals].ogg`,
    instrumental: `${base}${suffix} [Instrumental].ogg`,
  };
};

// Windows-1252 code points in 0x80-0x9F that differ from Latin-1.
const CP1252_HIGH: Record<number, number> = {
  0x20ac: 0x80,
  0x201a: 0x82,
  0x0192: 0x83,
  0x201e: 0x84,
  0x2026: 0x85,
  0x2020: 0x86,
  0x2021: 0x87,
  0x02c6: 0x88,
  0x2030: 0x89,
  0x0160: 0x8a,
  0x2039: 0x8b,
  0x0152: 0x8c,
  0x017d: 0x8e,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x2013: 0x96,
  0x2014: 0x97,
  0x02dc: 0x98,
  0x2122: 0x99,
  0x0161: 0x9a,
  0x203a: 0x9b,
  0x0153: 0x9c,
  0x017e: 0x9e,
  0x0178: 0x9f,
};

/** Encodes text as Windows-1252; null if any character has no such byte. */
export const encodeWindows1252 = (text: string): Uint8Array | null => {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp < 0x80 || (cp >= 0xa0 && cp <= 0xff)) out.push(cp);
    else {
      const b = CP1252_HIGH[cp];
      if (b === undefined) return null;
      out.push(b);
    }
  }
  return Uint8Array.from(out);
};

type Line = { start: number; end: number; next: number };

/** Splits into lines; `end` excludes the line break, `next` includes it. */
const splitLines = (bytes: Uint8Array, from: number): Line[] => {
  const lines: Line[] = [];
  let start = from;
  while (start < bytes.length) {
    let i = bytes.indexOf(0x0a, start);
    const next = i === -1 ? bytes.length : i + 1;
    if (i === -1) i = bytes.length;
    const end = i > start && bytes[i - 1] === 0x0d ? i - 1 : i;
    lines.push({ start, end, next });
    start = next;
  }
  return lines;
};

const keyOf = (bytes: Uint8Array, line: Line): string | null => {
  if (bytes[line.start] !== 0x23) return null;
  const colon = bytes.indexOf(0x3a, line.start);
  if (colon === -1 || colon >= line.end) return null;
  return new TextDecoder("latin1")
    .decode(bytes.subarray(line.start + 1, colon))
    .trim()
    .toUpperCase();
};

const valueOf = (bytes: Uint8Array, line: Line, decoded: boolean): string => {
  const colon = bytes.indexOf(0x3a, line.start);
  const raw = bytes.subarray(colon + 1, line.end);
  return new TextDecoder(decoded ? "windows-1252" : "utf-8")
    .decode(raw)
    .trim();
};

const bomLength = (bytes: Uint8Array): number =>
  bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;

/** Done when any stem header points to an existing file in the song folder. */
export const stemState = async (
  bytes: Uint8Array,
  songDir: string,
): Promise<StemState> => {
  const { converted } = decodeSongBytes(bytes);
  for (const line of splitLines(bytes, bomLength(bytes))) {
    if (bytes[line.start] !== 0x23) {
      if (line.end > line.start) break;
      continue;
    }
    const key = keyOf(bytes, line);
    if (key !== "VOCALS" && key !== "INSTRUMENTAL") continue;
    const value = valueOf(bytes, line, converted);
    if (value && (await safeSongFile(songDir, value))) return "done";
  }
  return "open";
};

type Edit = { at: number; remove: number; insert: Uint8Array };

/**
 * Sets #VOCALS/#INSTRUMENTAL on the raw bytes: only the two header lines are
 * replaced or inserted, every other byte (encoding, BOM, line endings) stays.
 */
export const withStemHeaders = (
  bytes: Uint8Array,
  files: StemFiles,
):
  | { ok: true; bytes: Uint8Array }
  | { ok: false; reason: "encoding" } => {
  const { converted } = decodeSongBytes(bytes);
  const encode = (s: string): Uint8Array | null =>
    converted ? encodeWindows1252(s) : new TextEncoder().encode(s);
  const vocals = encode(`#VOCALS:${files.vocals}`);
  const instrumental = encode(`#INSTRUMENTAL:${files.instrumental}`);
  if (!vocals || !instrumental) return { ok: false, reason: "encoding" };

  const bom = bomLength(bytes);
  const lines = splitLines(bytes, bom);
  const firstBreak = bytes.indexOf(0x0a);
  const eolText =
    firstBreak > 0 && bytes[firstBreak - 1] === 0x0d ? "\r\n" : "\n";
  const eol = new TextEncoder().encode(eolText);

  let vIdx = -1;
  let iIdx = -1;
  let lastHeader = -1;
  for (const [n, line] of lines.entries()) {
    if (bytes[line.start] !== 0x23) {
      if (line.end > line.start) break;
      continue;
    }
    lastHeader = n;
    const key = keyOf(bytes, line);
    if (key === "VOCALS" && vIdx === -1) vIdx = n;
    if (key === "INSTRUMENTAL" && iIdx === -1) iIdx = n;
  }

  const cat = (...parts: Uint8Array[]): Uint8Array => {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) {
      out.set(p, o);
      o += p.length;
    }
    return out;
  };
  const replace = (n: number, text: Uint8Array): Edit => {
    const line = lines[n] as Line;
    return { at: line.start, remove: line.end - line.start, insert: text };
  };
  // Inserts new lines after line n, handling a last line without break.
  const after = (n: number, texts: Uint8Array[]): Edit => {
    const line = lines[n] as Line;
    if (line.next === line.end) {
      // Unterminated last line: the break has to come first.
      return {
        at: line.end,
        remove: 0,
        insert: cat(...texts.flatMap((t) => [eol, t])),
      };
    }
    return {
      at: line.next,
      remove: 0,
      insert: cat(...texts.flatMap((t) => [t, eol])),
    };
  };

  const edits: Edit[] = [];
  if (vIdx !== -1 && iIdx !== -1) {
    edits.push(replace(vIdx, vocals), replace(iIdx, instrumental));
  } else if (vIdx !== -1) {
    edits.push(replace(vIdx, vocals), after(vIdx, [instrumental]));
  } else if (iIdx !== -1) {
    edits.push(replace(iIdx, instrumental), after(iIdx, [vocals]));
  } else if (lastHeader !== -1) {
    edits.push(after(lastHeader, [vocals, instrumental]));
  } else {
    edits.push({
      at: bom,
      remove: 0,
      insert: cat(vocals, eol, instrumental, eol),
    });
  }

  // Apply from the back so earlier offsets stay valid.
  edits.sort((a, b) => b.at - a.at);
  let out = bytes;
  for (const e of edits)
    out = cat(out.subarray(0, e.at), e.insert, out.subarray(e.at + e.remove));
  return { ok: true, bytes: out };
};
