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
// Letters NFKD does not decompose into a base letter plus accent.
const EXTRA_LATIN: Record<string, string> = {
  ł: "l", Ł: "L", ø: "o", Ø: "O", æ: "ae", Æ: "AE",
  œ: "oe", Œ: "OE", đ: "d", Đ: "D", ı: "i",
};

/**
 * Plain ASCII: a song file's #VOCALS value is then the same bytes in every
 * encoding, so no game can misread it (Melody Mania guesses encodings).
 */
const toAscii = (s: string): string =>
  s
    .replace(/[łŁøØæÆœŒđĐı]/g, (c) => EXTRA_LATIN[c] ?? c)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e]/g, "_");

export const stemFileNames = (
  artist: string,
  title: string,
  n = 1,
): StemFiles => {
  const base = toAscii(sanitizeForPath(`${artist} - ${title}`));
  const suffix = n === 1 ? "" : ` (${n})`;
  return {
    vocals: `${base}${suffix} [Vocals].ogg`,
    instrumental: `${base}${suffix} [Instrumental].ogg`,
  };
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
 * A Windows-1252 file as UTF-8 with BOM, like the editor saves it: Melody
 * Mania guesses such a file as UTF-8 and then cannot find its audio. A
 * non-UTF-8 #ENCODING header goes, or games would decode the new bytes as
 * the old encoding. Line endings and all other text stay as they are.
 */
const asUtf8 = (bytes: Uint8Array): Uint8Array => {
  const text = new TextDecoder("windows-1252")
    .decode(bytes)
    .split(/(?<=\n)/)
    .filter((line) => {
      const m = /^#ENCODING:(.*?)\r?\n?$/i.exec(line);
      return !m || /^\s*utf-?8\s*$/i.test(m[1] as string);
    })
    .join("");
  return new TextEncoder().encode(`\uFEFF${text}`);
};

/**
 * Sets #VOCALS/#INSTRUMENTAL on the raw bytes: only the two header lines are
 * replaced or inserted, every other byte (BOM, line endings) stays. The one
 * exception is a Windows-1252 file, which is converted to UTF-8 first.
 */
export const withStemHeaders = (
  original: Uint8Array,
  files: StemFiles,
): Uint8Array => {
  const bytes = decodeSongBytes(original).converted
    ? asUtf8(original)
    : original;
  const vocals = new TextEncoder().encode(`#VOCALS:${files.vocals}`);
  const instrumental = new TextEncoder().encode(
    `#INSTRUMENTAL:${files.instrumental}`,
  );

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
  return out;
};
