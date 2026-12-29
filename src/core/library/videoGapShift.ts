// Folds the USDB video offset into the song timeline. On USDB, #GAP refers to
// the creator's MP3 while #VIDEOGAP (seconds, positive = video intro) tells
// players how far to shift the picture. This app plays audio and picture from
// the same video file, so the offset has to move into the timeline itself. The
// #DLHVIDEOGAP marker records it so it can be taken out again.
//
// Editing is line based: only the affected values change, everything else
// (line endings, BOM, header order, spacing) stays byte for byte. Shifted
// numbers are computed in integer microseconds and written without trailing
// zeros, using the decimal separator of the old value (of #BPM if the old value
// has none). A value that would not come back identically on removal (e.g.
// "9800.50" or "012") makes the shift refuse instead of rewriting the file.

import { codedError } from "../codedError.ts";

export const SHIFT_HEADER = "DLHVIDEOGAP";

/** Shifted headers and how many microseconds one of their units is. */
const SHIFTED_UNITS: Readonly<Record<string, number>> = {
  GAP: 1_000,
  END: 1_000,
  START: 1_000_000,
  PREVIEWSTART: 1_000_000,
};

interface HeaderLine {
  index: number;
  /** Upper-cased, trimmed header name. */
  key: string;
  /** Everything up to and including the colon (and a BOM). */
  prefix: string;
  value: string;
  eol: string;
}

const splitLines = (text: string): string[] => text.split(/(?<=\n)/);

const headerLines = (lines: readonly string[]): HeaderLine[] => {
  const headers: HeaderLine[] = [];
  for (const [index, line] of lines.entries()) {
    const match = /^(\uFEFF?#([^:\r\n]*):)([^\r\n]*)(\r?\n)?$/.exec(line);
    if (match) {
      const [, prefix = "", name = "", value = "", eol = ""] = match;
      const key = name.trim().toUpperCase();
      headers.push({ index, key, prefix, value, eol });
    } else if (line.replace("\uFEFF", "").trim() !== "") {
      break; // the first note line ends the header block
    }
  }
  return headers;
};

const toNumber = (value: string): number | null => {
  const trimmed = value.trim();
  return /^-?\d+([.,]\d+)?$/.test(trimmed)
    ? Number(trimmed.replace(",", "."))
    : null;
};

const formatLike = (value: number, old: string, fallback: string): string => {
  const separator = /[.,]/.exec(old)?.[0] ?? fallback;
  const [, lead = "", trail = ""] = /^(\s*).*?(\s*)$/.exec(old) ?? [];
  return `${lead}${String(value).replace(".", separator)}${trail}`;
};

/** The new value of one timeline header, checked to be reversible. */
const shiftValue = (
  header: HeaderLine,
  seconds: number,
  unit: number,
  fallback: string,
  applying: boolean,
): string => {
  const move = (value: string, by: number): string => {
    const number = toNumber(value);
    if (number === null) {
      throw codedError("usdbShiftUnsupported", header.key);
    }
    const micros = Math.round(number * unit) + Math.round(by * 1_000_000);
    return formatLike(micros / unit, value, fallback);
  };
  const shifted = move(header.value, seconds);
  // Only applying is limited: removal must work on any file, also one whose
  // GAP was negative before or has been lowered since.
  if (applying && header.key === "GAP" && (toNumber(shifted) ?? 0) < 0) {
    throw codedError("usdbVideoStartsLate");
  }
  if (move(shifted, -seconds) !== header.value) {
    throw codedError("usdbShiftUnsupported", header.key);
  }
  return shifted;
};

/** Writes the shifted timeline values into `lines`. */
const shiftTimeline = (
  lines: string[],
  headers: readonly HeaderLine[],
  seconds: number,
  applying: boolean,
): void => {
  const bpm = headers.find((h) => h.key === "BPM")?.value ?? "";
  const fallback = bpm.includes(",") ? "," : ".";
  for (const header of headers) {
    const unit = SHIFTED_UNITS[header.key];
    if (unit === undefined) continue;
    const value = shiftValue(header, seconds, unit, fallback, applying);
    lines[header.index] = `${header.prefix}${value}${header.eol}`;
  }
};

/** Keeps a BOM in front when a header line is renamed. */
const renamed = (header: HeaderLine, name: string, value: string): string => {
  const bom = header.prefix.startsWith("\uFEFF") ? "\uFEFF" : "";
  return `${bom}#${name}:${value}${header.eol}`;
};

export const applyVideoGapShift = (text: string, seconds: number): string => {
  if (seconds === 0) return text;
  const lines = splitLines(text);
  const headers = headerLines(lines);
  const gap = headers.find((h) => h.key === "GAP");
  const videoGaps = headers.filter((h) => h.key === "VIDEOGAP");
  const [videoGap] = videoGaps;
  const unusable =
    !Number.isFinite(seconds) ||
    !gap ||
    headers.some((h) => h.key === SHIFT_HEADER) ||
    videoGaps.length > 1 ||
    // The marker stands for the file's own value; another one would be lost.
    (videoGap && toNumber(videoGap.value) !== seconds) ||
    // Removal writes "#VIDEOGAP:", so any other spelling would not survive.
    (videoGap && videoGap.prefix.replace("\uFEFF", "") !== "#VIDEOGAP:");
  if (unusable) throw codedError("usdbShiftUnsupported");

  shiftTimeline(lines, headers, seconds, true);

  if (videoGap) {
    lines[videoGap.index] = renamed(videoGap, SHIFT_HEADER, videoGap.value);
  } else {
    const eol = gap.eol || "\n";
    lines[gap.index] += gap.eol ? "" : eol;
    lines.splice(gap.index + 1, 0, `#${SHIFT_HEADER}:${seconds}${eol}`);
  }
  return lines.join("");
};

export const removeVideoGapShift = (
  text: string,
): { text: string; seconds: number | null } => {
  const lines = splitLines(text);
  const headers = headerLines(lines);
  const marker = headers.find((h) => h.key === SHIFT_HEADER);
  if (!marker) return { text, seconds: null };
  const seconds = toNumber(marker.value);
  if (seconds === null) {
    throw codedError("usdbShiftUnsupported", SHIFT_HEADER);
  }

  // A VIDEOGAP added next to the marker would end up twice: drop a repetition,
  // but never throw away a different value.
  const extras = headers.filter((h) => h.key === "VIDEOGAP");
  if (extras.some((h) => toNumber(h.value) !== seconds)) {
    throw codedError("usdbShiftUnsupported", "VIDEOGAP");
  }

  shiftTimeline(lines, headers, -seconds, false);
  for (const header of extras) lines[header.index] = "";
  lines[marker.index] = renamed(marker, "VIDEOGAP", marker.value);
  return { text: lines.join(""), seconds };
};

/** The offset still waiting to be folded in, or null when there is none. */
export const pendingVideoGap = (text: string): number | null => {
  const headers = headerLines(splitLines(text));
  const read = (key: string): string =>
    headers.find((h) => h.key === key)?.value.trim() ?? "";
  const seconds = toNumber(read("VIDEOGAP"));
  const mp3 = read("MP3").toLowerCase();
  const sharedFile = mp3 !== "" && mp3 === read("VIDEO").toLowerCase();
  const marked = headers.some((h) => h.key === SHIFT_HEADER);
  return seconds !== null && seconds !== 0 && sharedFile && !marked
    ? seconds
    : null;
};
