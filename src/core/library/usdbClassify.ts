// src/core/library/usdbClassify.ts
// Decides what a USDB update would change in a local song file, and whether
// the app may take it over without asking. Pure: texts in, verdict out.
//
// Notes are compared on a millisecond timeline per singer, so the same song
// written on another grid (BPM x 1.5, RELATIVE vs absolute, P1/P2/P1 blocks)
// still counts as the same song.

import {
  beatMs,
  beatToMs,
  type EditNote,
  headerValue,
  msToBeat,
  type NoteType,
  parseSongTxt,
  type SongTxt,
  type Timing,
  timingOf,
} from "../edit/songTxt.ts";
import { inspectSongText, type LibraryIssueCode } from "./inspect.ts";
import { LOCAL_HEADERS, MUSICAL_HEADERS } from "./songHeaders.ts";
import { removeVideoGapShift } from "./videoGapShift.ts";

export type UsdbCategory =
  | "identical"
  | "localEdited"
  | "gridOnly"
  | "metadataOnly"
  | "fixesErrors"
  | "timing"
  | "content";

/** Countable differences, as codes: the renderer words them. */
export type UsdbFact =
  | {
      code:
        | "notesAdded"
        | "notesRemoved"
        | "pitchChanged"
        | "syllableChanged"
        | "breaksMoved"
        /** Notes whose length moved beyond the tolerance (start and end compared). */
        | "lengthChanged"
        /** Without a usable BPM on one side: notes whose beat or length differ. */
        | "notesMoved";
      count: number;
    }
  | { code: "typeChanged"; from: NoteType; to: NoteType; count: number }
  | { code: "gapShift"; ms: number }
  | { code: "onsetShift"; meanMs: number; maxMs: number }
  | { code: "bpm"; from: number; to: number }
  | { code: "metadata"; key: string; from?: string; to?: string }
  /**
   * A musical header (MUSICAL_HEADERS) added or changed, values as written.
   * Also BPM/GAP when one side has no usable BPM and no timeline exists.
   */
  | { code: "timingHeader"; key: string; from?: string; to?: string }
  /**
   * A metadata header the stored USDB version had, that the user removed and
   * USDB changed since: `to` is USDB's new value. The user decides.
   */
  | { code: "localHeaderRemoved"; key: string; to: string }
  /**
   * A beat header only the local file has, moved to USDB's grid: rounding to
   * a whole beat shifts it by more than half a beat of the old grid.
   */
  | { code: "beatHeaderRounded"; key: string; from: string; to: string }
  /** A beat header only the local file has that falls outside the song on USDB's grid. */
  | { code: "beatHeaderDropped"; key: string; from: string }
  | { code: "errorFixed" | "errorAdded"; issue: LibraryIssueCode }
  | { code: "localUnreadable" };

export type UsdbClassification = {
  category: UsdbCategory;
  /** The app may take the update over by itself. */
  unambiguous: boolean;
  facts: UsdbFact[];
};

/** Errors in text and format: the only ones a USDB version can fix. */
const TEXT_ERROR_CODES: ReadonlySet<LibraryIssueCode> = new Set<
  LibraryIssueCode
>([
  "endMarkerMissing",
  "artistTitleMissing",
  "bpmInvalid",
  "gapInvalid",
  "noteInvalid",
  "noteOverlap",
]);

/**
 * Fixes that change nothing else. Any other fixed error comes with changed
 * notes or timing headers anyway.
 */
const CLEAN_FIXES: ReadonlySet<LibraryIssueCode> = new Set<LibraryIssueCode>([
  "endMarkerMissing",
  "artistTitleMissing",
]);

/** Folder name and library entry hang on these; the user decides. */
const NAME_HEADERS: ReadonlySet<string> = new Set(["ARTIST", "TITLE"]);
/** Musical headers counted in beats, compared on the timeline. */
const BEAT_HEADERS: ReadonlySet<string> = new Set([
  "MEDLEYSTARTBEAT",
  "MEDLEYENDBEAT",
]);
/** BPM and GAP go into the timeline itself; RELATIVE is resolved by the parser. */
const TIMELINE_HEADERS: ReadonlySet<string> = new Set(["BPM", "GAP"]);

const MAX_TOLERANCE_MS = 25;
/** Above this the notes moved as a whole: a GAP shift hiding in the tolerance. */
const MAX_MEAN_SHIFT_MS = 5;
/** Float noise from beat conversions, not a shift. */
const EPSILON_MS = 1e-6;

/** What a local-only beat header becomes on the merged grid (undefined: it goes). */
export type BeatHeaderMove = {
  key: string;
  from: string;
  to: string | undefined;
  /** Set when the move is more than a conversion: rounded far, or dropped. */
  fact?: UsdbFact;
};

/**
 * Pairs every note of `local` with the same note of `remote`, voice by
 * voice; null when a voice has a different number of notes.
 */
const pairedNotes = (local: SongTxt, remote: SongTxt): [EditNote, EditNote][] | null => {
  const a = voicesOf(local);
  const b = voicesOf(remote);
  const pairs: [EditNote, EditNote][] = [];
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(key)?.notes ?? [];
    const y = b.get(key)?.notes ?? [];
    if (x.length !== y.length) return null;
    for (const [i, note] of x.entries()) pairs.push([note, y[i] as EditNote]);
  }
  return pairs;
};

/**
 * The beat headers (MEDLEYSTARTBEAT, MEDLEYENDBEAT) only `local` has, as
 * they must read once the notes and BPM/GAP come from `remote`. They mark
 * notes, so they follow the notes:
 * - new BPM, notes at the same times (a new grid): through the millisecond
 *   timeline, rounded to the nearest beat;
 * - otherwise, notes that can be paired: from the paired note at or before
 *   the header (before all notes: the earliest note of any voice), its
 *   offset scaled by the BPM ratio. At the same BPM this keeps the beat on
 *   a GAP-only change and follows notes USDB numbered anew;
 * - notes that cannot be paired: the beat stays at the same BPM; with a new
 *   BPM it is scaled by the BPM ratio, always reported (a guess).
 * Rounding by more than half an old beat is reported. A header before beat
 * 0 or after the end of the last note goes, reported. Empty when one side
 * has no usable BPM.
 */
export const moveLocalBeatHeaders = (
  local: SongTxt,
  remote: SongTxt,
): BeatHeaderMove[] => {
  const t1 = timingOf(local);
  const t2 = timingOf(remote);
  if (!t1 || !t2) return [];
  const l = headerMap(local);
  const r = headerMap(remote);
  let lastEnd = 0;
  for (const track of remote.tracks)
    for (const note of track.notes)
      lastEnd = Math.max(lastEnd, note.beat + note.length);
  const ratio = t2.bpm / t1.bpm;
  const sameBpm = t1.bpm === t2.bpm;
  const pairs = pairedNotes(local, remote);
  const tolerance = Math.min(MAX_TOLERANCE_MS, Math.max(beatMs(t1.bpm), beatMs(t2.bpm)) / 2);
  const sameTimes =
    pairs !== null &&
    pairs.every(
      ([x, y]) =>
        Math.abs(beatToMs(t2, y.beat) - beatToMs(t1, x.beat)) <= tolerance + EPSILON_MS &&
        Math.abs(beatToMs(t2, y.beat + y.length) - beatToMs(t1, x.beat + x.length)) <=
          tolerance + EPSILON_MS,
    );
  const moves: BeatHeaderMove[] = [];
  for (const key of BEAT_HEADERS) {
    const from = l.get(key);
    if (from === undefined || r.has(key)) continue;
    const beat = numberOf(from);
    if (!Number.isFinite(beat)) continue;
    let exact: number;
    let guessed = false;
    if (!sameBpm && sameTimes) exact = msToBeat(t2, beatToMs(t1, beat));
    else if (pairs !== null && pairs.length > 0) {
      // The last note starting at or before the header, else the earliest.
      let anchor = pairs.reduce((a, p) => (p[0].beat < a[0].beat ? p : a));
      for (const pair of pairs)
        if (pair[0].beat <= beat && (anchor[0].beat > beat || pair[0].beat > anchor[0].beat))
          anchor = pair;
      exact = anchor[1].beat + (beat - anchor[0].beat) * ratio;
    } else if (sameBpm) exact = beat;
    else {
      exact = beat * ratio;
      guessed = true;
    }
    const rounded = Math.round(exact);
    if (rounded < 0 || rounded > lastEnd) {
      moves.push({ key, from, to: undefined, fact: { code: "beatHeaderDropped", key, from } });
      continue;
    }
    const to = String(rounded);
    if (to === from && sameBpm) continue;
    const off =
      guessed ||
      Math.abs(rounded - exact) * beatMs(t2.bpm) > beatMs(t1.bpm) / 2 + EPSILON_MS;
    moves.push({
      key,
      from,
      to,
      ...(off ? { fact: { code: "beatHeaderRounded" as const, key, from, to } } : {}),
    });
  }
  return moves;
};

/** One singer's notes in order, and after which of them a line ends. */
type Voice = { notes: EditNote[]; breaks: Set<number> };

/**
 * Groups tracks by singer: a duet written P1, P2, P1 has three tracks but
 * two voices. A solo track counts as P1.
 */
const voicesOf = (song: SongTxt): Map<string, Voice> => {
  const voices = new Map<string, Voice>();
  for (const track of song.tracks) {
    if (track.notes.length === 0) continue;
    const key = (track.marker ?? "P1").replace(/\s/g, "");
    const voice = voices.get(key) ?? { notes: [], breaks: new Set<number>() };
    // A later block of the same singer starts on a new line.
    if (voice.notes.length > 0) voice.breaks.add(voice.notes.length - 1);
    for (const [i, note] of track.notes.entries())
      if (note.breakAfter) voice.breaks.add(voice.notes.length + i);
    voice.notes.push(...track.notes);
    voices.set(key, voice);
  }
  // A break after a singer's last note shows nothing in any game.
  for (const voice of voices.values())
    voice.breaks.delete(voice.notes.length - 1);
  return voices;
};

/** Upper-case keys, trimmed values; an empty value counts as absent, as on USDB. */
const headerMap = (song: SongTxt): Map<string, string> => {
  const map = new Map<string, string>();
  for (const { key } of song.headers) {
    const upper = key.trim().toUpperCase();
    if (map.has(upper)) continue;
    const value = headerValue(song, key)?.trim() ?? "";
    if (value !== "") map.set(upper, value);
  }
  return map;
};

const numberOf = (value: string): number => Number(value.replace(",", "."));

const textErrors = (text: string): Set<LibraryIssueCode> =>
  new Set(
    inspectSongText(text)
      .map((issue) => issue.code)
      .filter((code) => TEXT_ERROR_CODES.has(code)),
  );

/** A header fact; `from`/`to` are left out where the header is absent. */
const headerFact = (
  code: "metadata" | "timingHeader",
  key: string,
  from: string | undefined,
  to: string | undefined,
): UsdbFact => ({
  code,
  key,
  ...(from === undefined ? {} : { from }),
  ...(to === undefined ? {} : { to }),
});

type Comparison = {
  facts: UsdbFact[];
  /**
   * Decided from the flags below, never from `facts`: every difference sets
   * a flag, even one no fact describes.
   */
  unchanged: boolean;
  /** Notes, syllables, pitches, types or line breaks differ. */
  content: boolean;
  /** The timeline or a musical header differs beyond the tolerance. */
  timing: boolean;
  /** BPM differs, the timeline does not. */
  grid: boolean;
  metadata: boolean;
  fixed: LibraryIssueCode[];
  /** Something that keeps the update from being taken over by itself. */
  blocked: boolean;
  /** A metadata header with a local value gets a different one. */
  replacesMetadata: boolean;
};

/** Headers that carry no notes or timing and are not local (upper case). */
const isMetadataHeader = (key: string): boolean =>
  !LOCAL_HEADERS.has(key) && !MUSICAL_HEADERS.has(key);

/**
 * Three-way view of the metadata headers (GENRE, YEAR, TITLE, ...) against
 * the USDB version stored at the last download or update. `kept`: changed
 * (or added, or deleted) locally while USDB kept the stored value; the local
 * value stays. `conflicts`: changed on both sides to different values; the
 * user decides. Musical headers are left out: a local edit of one makes the
 * song localEdited anyway.
 */
export const metadataEditsSinceBase = (
  local: SongTxt,
  remote: SongTxt,
  base: SongTxt,
): { kept: Set<string>; conflicts: Set<string> } => {
  const l = headerMap(local);
  const r = headerMap(remote);
  const b = headerMap(base);
  const kept = new Set<string>();
  const conflicts = new Set<string>();
  for (const key of new Set([...l.keys(), ...r.keys(), ...b.keys()])) {
    if (!isMetadataHeader(key)) continue;
    const lv = l.get(key);
    const rv = r.get(key);
    const bv = b.get(key);
    if (lv === rv || lv === bv) continue;
    if (rv === bv) kept.add(key);
    else conflicts.add(key);
  }
  return { kept, conflicts };
};

/**
 * What changes when `before` is replaced by `after`. Headers in `skip`
 * (upper case) are not compared.
 */
const compare = (
  beforeText: string,
  before: SongTxt,
  afterText: string,
  after: SongTxt,
  skip: ReadonlySet<string> = new Set(),
  /** Headers only `before` has stay (the merge keeps them): no difference. */
  keepsOwnHeaders = false,
): Comparison => {
  const facts: UsdbFact[] = [];
  let content = false;
  let timing = false;
  let grid = false;
  let metadata = false;
  let blocked = false;
  let replacesMetadata = false;

  // Notes, paired in order per singer.
  const beforeVoices = voicesOf(before);
  const afterVoices = voicesOf(after);
  let added = 0;
  let removed = 0;
  let pitch = 0;
  let syllable = 0;
  let breaks = 0;
  let allPaired = true;
  const types = new Map<string, { from: NoteType; to: NoteType; count: number }>();
  const pairs: [EditNote, EditNote][] = [];
  for (const key of new Set([...beforeVoices.keys(), ...afterVoices.keys()])) {
    const a = beforeVoices.get(key) ?? { notes: [], breaks: new Set<number>() };
    const b = afterVoices.get(key) ?? { notes: [], breaks: new Set<number>() };
    if (a.notes.length !== b.notes.length) {
      allPaired = false;
      if (b.notes.length > a.notes.length) added += b.notes.length - a.notes.length;
      else removed += a.notes.length - b.notes.length;
      continue;
    }
    for (const [i, x] of a.notes.entries()) {
      const y = b.notes[i] as EditNote;
      pairs.push([x, y]);
      if (x.pitch !== y.pitch) pitch += 1;
      // Verbatim: a leading space separates words.
      if (x.syllable !== y.syllable) syllable += 1;
      if (x.type !== y.type) {
        const typeKey = `${x.type}>${y.type}`;
        const entry = types.get(typeKey) ?? { from: x.type, to: y.type, count: 0 };
        entry.count += 1;
        types.set(typeKey, entry);
      }
    }
    const onlyA = [...a.breaks].filter((i) => !b.breaks.has(i)).length;
    const onlyB = [...b.breaks].filter((i) => !a.breaks.has(i)).length;
    breaks += Math.max(onlyA, onlyB);
  }
  if (added > 0) facts.push({ code: "notesAdded", count: added });
  if (removed > 0) facts.push({ code: "notesRemoved", count: removed });
  if (pitch > 0) facts.push({ code: "pitchChanged", count: pitch });
  if (syllable > 0) facts.push({ code: "syllableChanged", count: syllable });
  for (const entry of types.values()) facts.push({ code: "typeChanged", ...entry });
  if (breaks > 0) facts.push({ code: "breaksMoved", count: breaks });
  content =
    !allPaired || pitch > 0 || syllable > 0 || types.size > 0 || breaks > 0;

  // The timeline.
  const beforeHeaders = headerMap(before);
  const afterHeaders = headerMap(after);
  const t1 = timingOf(before);
  const t2 = timingOf(after);
  let tolerance = 0;
  if (t1 && t2) {
    tolerance = Math.min(
      MAX_TOLERANCE_MS,
      Math.max(beatMs(t1.bpm), beatMs(t2.bpm)) / 2,
    );
    if (t1.bpm !== t2.bpm) facts.push({ code: "bpm", from: t1.bpm, to: t2.bpm });
    if (t1.gap !== t2.gap)
      facts.push({ code: "gapShift", ms: Math.round(t2.gap - t1.gap) });
    let outside = false;
    let sum = 0;
    let max = 0;
    let lengths = 0;
    const at = (t: Timing, beat: number) => beatToMs(t, beat);
    for (const [x, y] of pairs) {
      const start = at(t2, y.beat) - at(t1, x.beat);
      const end = at(t2, y.beat + y.length) - at(t1, x.beat + x.length);
      sum += start;
      max = Math.max(max, Math.abs(start));
      if (Math.max(Math.abs(start), Math.abs(end)) > tolerance + EPSILON_MS) {
        outside = true;
        // onsetShift covers moved starts; a note that also changed length
        // (its end moved differently from its start) is counted here.
        if (Math.abs(end - start) > tolerance + EPSILON_MS) lengths += 1;
      }
    }
    const mean = pairs.length > 0 ? sum / pairs.length : 0;
    if (allPaired && Math.round(max) > 0)
      facts.push({ code: "onsetShift", meanMs: Math.round(mean), maxMs: Math.round(max) });
    if (lengths > 0) facts.push({ code: "lengthChanged", count: lengths });
    // Same BPM: the same notes land exactly, so any GAP change is a shift.
    const same =
      !outside &&
      (t1.bpm === t2.bpm
        ? t1.gap === t2.gap
        : Math.abs(mean) < MAX_MEAN_SHIFT_MS);
    if (!same) timing = true;
    else if (t1.bpm !== t2.bpm) grid = true;
  } else {
    // No usable BPM on one side: only a literal match counts as unchanged.
    for (const key of TIMELINE_HEADERS) {
      const from = beforeHeaders.get(key);
      const to = afterHeaders.get(key);
      if (from === to) continue;
      timing = true;
      facts.push(headerFact("timingHeader", key, from, to));
    }
    const moved = pairs.filter(
      ([x, y]) => x.beat !== y.beat || x.length !== y.length,
    ).length;
    if (moved > 0) {
      timing = true;
      facts.push({ code: "notesMoved", count: moved });
    }
  }

  // Headers.
  const keys = new Set([...beforeHeaders.keys(), ...afterHeaders.keys()]);
  for (const key of keys) {
    if (LOCAL_HEADERS.has(key) || TIMELINE_HEADERS.has(key) || skip.has(key))
      continue;
    const from = beforeHeaders.get(key);
    const to = afterHeaders.get(key);
    const musical = MUSICAL_HEADERS.has(key);
    if (from === to) continue;
    if (to === undefined && keepsOwnHeaders) continue;
    if (
      musical &&
      from !== undefined &&
      to !== undefined &&
      Number.isFinite(numberOf(from)) &&
      Number.isFinite(numberOf(to))
    ) {
      const equal =
        BEAT_HEADERS.has(key) && t1 && t2
          ? Math.abs(beatToMs(t2, numberOf(to)) - beatToMs(t1, numberOf(from))) <=
            tolerance + EPSILON_MS
          : numberOf(from) === numberOf(to);
      if (equal) continue;
    }
    if (musical) timing = true;
    else metadata = true;
    // A header the update would remove: never by itself.
    if (to === undefined) blocked = true;
    facts.push(headerFact(musical ? "timingHeader" : "metadata", key, from, to));
    if (!musical && from !== undefined) replacesMetadata = true;
    // Filling in a missing artist or title is a fix; changing one is not.
    if (NAME_HEADERS.has(key) && from !== undefined) blocked = true;
  }

  // Errors in text and format. An artist or title the user deleted, while
  // USDB kept it, stays deleted (skipped above): the update fixes nothing.
  // This reads `skip` as classifyUsdbUpdate passes it (metadata edits the
  // merge keeps). editedSinceBase passes other keys and reads only
  // content/timing, so the suppression does not matter there.
  const beforeErrors = textErrors(beforeText);
  const afterErrors = textErrors(afterText);
  const keepsMissingName = [...NAME_HEADERS].some(
    (key) => skip.has(key) && !beforeHeaders.has(key),
  );
  const fixed = [...beforeErrors].filter(
    (code) =>
      !afterErrors.has(code) &&
      !(code === "artistTitleMissing" && keepsMissingName),
  );
  for (const issue of fixed) facts.push({ code: "errorFixed", issue });
  const errorsAdded = [...afterErrors].filter((code) => !beforeErrors.has(code));
  for (const issue of errorsAdded) facts.push({ code: "errorAdded", issue });
  if (errorsAdded.length > 0) blocked = true;
  if (fixed.some((code) => !CLEAN_FIXES.has(code))) blocked = true;

  const unchanged =
    !content &&
    !timing &&
    !grid &&
    !metadata &&
    fixed.length === 0 &&
    errorsAdded.length === 0;
  return {
    facts,
    unchanged,
    content,
    timing,
    grid,
    metadata,
    fixed,
    blocked,
    replacesMetadata,
  };
};

/**
 * The user changed the file musically since the last USDB version was
 * stored: notes, line breaks, the timeline or a musical header. Metadata
 * edits (GENRE, a fixed typo in TITLE) do not count: metadataEditsSinceBase
 * keeps them or hands them to the user.
 *
 * A header only the local file has (neither the base nor USDB) does not
 * count either: the merge keeps it, so it stands in no update's way. It is
 * also what a header USDB dropped looks like once an identical or gridOnly
 * update stored USDB's version as the base and left the file as it was.
 */
const editedSinceBase = (
  baseText: string,
  base: SongTxt,
  localText: string,
  local: SongTxt,
  remote: SongTxt,
): boolean => {
  const b = headerMap(base);
  const r = headerMap(remote);
  const localOnly = new Set(
    [...headerMap(local).keys()].filter((key) => !b.has(key) && !r.has(key)),
  );
  // The grid alone is no edit: a gridOnly update keeps the local file on its
  // grid and only stores USDB's version as the base. Only content and timing
  // are read here: header facts and error fixes of this comparison (which
  // `localOnly` as skip can also affect) play no part.
  const c = compare(baseText, base, localText, local, localOnly);
  return c.content || c.timing;
};

/**
 * `facts` with each conflicting metadata header the user removed (and USDB
 * changed) told as such: compared against the local file it would read as
 * a header USDB adds.
 */
const removedByUser = (
  facts: UsdbFact[],
  local: SongTxt,
  remote: SongTxt,
  base: SongTxt | null | undefined,
  conflicts: ReadonlySet<string>,
): UsdbFact[] => {
  if (!base) return facts;
  const l = headerMap(local);
  const r = headerMap(remote);
  const b = headerMap(base);
  return facts.map((f) => {
    if (f.code !== "metadata" || !conflicts.has(f.key)) return f;
    const to = r.get(f.key);
    return b.has(f.key) && !l.has(f.key) && to !== undefined
      ? { code: "localHeaderRemoved", key: f.key, to }
      : f;
  });
};

/** The parsed text; null if it cannot be read. */
const parseOrNull = (text: string): SongTxt | null => {
  try {
    return parseSongTxt(text);
  } catch {
    return null;
  }
};

/**
 * Sorts a USDB update into the first category that applies, from identical
 * down to content. remoteText is what remoteTextOf produces; baseText is the
 * USDB version stored at the last download or update, if any. A video offset
 * folded into localText or baseText is taken out before comparing.
 *
 * With a base, USDB is the only side that can bring anything new: a remote
 * text equal to the base is identical whatever the local file holds (the
 * user kept or edited their version), and a metadata header only the user
 * changed is not compared (mergeUsdbUpdate keeps it). A metadata header
 * both sides changed differently makes the song localEdited.
 *
 * Without a base nothing tells a local edit from an older USDB value: a
 * metadata header whose local value USDB would replace makes the song wait
 * for the user (same category, not unambiguous). Adding a missing header,
 * gridOnly and clean error fixes stay automatic.
 * Throws SongTxtError if remoteText does not parse.
 */
export const classifyUsdbUpdate = (input: {
  localText: string;
  remoteText: string;
  baseText?: string;
}): UsdbClassification => {
  // Nothing new on USDB since the stored version (e.g. "keep local").
  if (input.baseText !== undefined && input.baseText === input.remoteText)
    return { category: "identical", unambiguous: false, facts: [] };
  let localText: string;
  let baseText: string | undefined;
  let local: SongTxt;
  try {
    localText = removeVideoGapShift(input.localText).text;
    if (input.baseText !== undefined)
      baseText = removeVideoGapShift(input.baseText).text;
    local = parseSongTxt(localText);
  } catch {
    return {
      category: "content",
      unambiguous: false,
      facts: [{ code: "localUnreadable" }],
    };
  }
  const remote = parseSongTxt(input.remoteText);
  // A base that cannot be read proves nothing; assume the worst.
  const base = baseText === undefined ? undefined : parseOrNull(baseText);
  const edits = base
    ? metadataEditsSinceBase(local, remote, base)
    : { kept: new Set<string>(), conflicts: new Set<string>() };
  const c = compare(localText, local, input.remoteText, remote, edits.kept, true);
  if (c.unchanged)
    return { category: "identical", unambiguous: false, facts: c.facts };
  if (
    base === null ||
    (base !== undefined &&
      baseText !== undefined &&
      (edits.conflicts.size > 0 ||
        editedSinceBase(baseText, base, localText, local, remote)))
  )
    return {
      category: "localEdited",
      unambiguous: false,
      facts: removedByUser(c.facts, local, remote, base, edits.conflicts),
    };

  // gridOnly means nothing but the grid: the update then leaves the file as
  // it is. Anything else that changes rewrites it, the grid included.
  const category: UsdbCategory = c.content
    ? "content"
    : c.timing
      ? "timing"
      : c.metadata
        ? "metadataOnly"
        : c.fixed.length > 0
          ? "fixesErrors"
          : c.grid
            ? "gridOnly"
            : // Only errors the update would add: worse, never automatic.
              "content";
  // Local-only beat headers follow a rewrite; reported where that is more
  // than a conversion.
  const moved =
    category === "gridOnly"
      ? []
      : moveLocalBeatHeaders(local, remote).flatMap((m) => (m.fact ? [m.fact] : []));
  const facts = [...c.facts, ...moved];
  const unambiguous =
    (category === "gridOnly" ||
      category === "metadataOnly" ||
      category === "fixesErrors") &&
    !c.blocked &&
    moved.length === 0 &&
    !(base === undefined && c.replacesMetadata);
  return { category, unambiguous, facts };
};
