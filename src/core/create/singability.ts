// src/core/create/singability.ts
// Two measurements that need no human reference as ground truth: can a set
// of notes be sung along to the original vocal (singability), and does a
// reference sit where the voice is (reference fit). Both are pure.
//
// What the pitch track is. The pipeline writes `originalPitch.json` next to
// song_data.json (python-sidecar/ultrastar_pipeline/verarbeitung.py, the
// `trace = {...}` block at the end of the run):
//   { "midiOffset": 60, "points": [{ "ms": <time>, "pitch": <midi - 60> }] }
// - `points` holds the VOICED frames only (`for p in verlauf if p.voiced`);
//   an unvoiced stretch is a gap in the list, not a point with a marker.
// - `pitch` is the measured MIDI value minus `midiOffset`, NOT rounded: a
//   fractional number of semitones.
// - `ms` is the frame time in milliseconds, rounded to 3 decimals, ascending.
//   The frame distance is the pitch model's: 10 ms for torchcrepe
//   (pitch.py, TORCHCREPE_PARAMETER["hop_ms"]); swift-f0, the default, hands
//   back its own timestamps (about 16 ms apart).
// - `midiOffset` is MIDI_NULLAGE = 60 (notes.py); files the editor wrote for
//   older songs may carry 48.
//
// What a note pitch is. notes.py derives a note's pitch from the same
// frames as `round(median(midi)) - MIDI_NULLAGE`, so in files of one run a
// note pitch P and a point pitch P are the same semitone (MIDI 60 + P). A
// reference song.txt counts from C as well (pitch 0 = a C); which octave
// its author meant differs between files, and the game ignores octaves, so
// everything here compares pitch classes: (pitch + midiOffset) modulo 12 for
// a point, pitch modulo 12 for a note. Both offsets in use are multiples
// of 12.
import type { NoteKind, ReferenceSong } from "./evaluate.ts";

export type PitchPoint = { ms: number; pitch: number };
export type PitchTrack = { midiOffset: number; points: PitchPoint[] };

/** A note with absolute times, as both measurements need it. */
export type TimedNote = {
  startMs: number;
  endMs: number;
  pitch: number;
  kind: NoteKind;
};

/** Distance between two samples inside a note. */
export const SAMPLE_STEP_MS = 10;
/** A pitch point further away than this says nothing about a sample. */
export const POINT_REACH_MS = 10;
/** The game's "medium" difficulty: one semitone off still scores. */
export const SEMITONE_TOLERANCE = 1;

/**
 * Normal and golden notes earn points. Freestyle notes never do, and rap
 * notes are scored on rhythm only - neither tells whether the pitch can be
 * sung, so both count as time in which nothing can be earned.
 */
export const isScoreable = (kind: NoteKind): boolean =>
  kind === ":" || kind === "*";

/**
 * The notes of a parsed song.txt with start and end in ms - the same
 * beat-to-ms conversion the timing comparison uses (parseReferenceTxt).
 * A syllable built by hand without an end has no length and is ignored by
 * both measurements.
 */
export const timedNotes = (song: ReferenceSong): TimedNote[] =>
  song.syllables.map((s) => ({
    startMs: s.onsetMs,
    endMs: s.endMs ?? s.onsetMs,
    pitch: s.pitch,
    kind: s.kind ?? ":",
  }));

/** Reads an originalPitch.json; null when it is not one. */
export const parsePitchTrack = (value: unknown): PitchTrack | null => {
  if (typeof value !== "object" || value === null) return null;
  const v = value as { midiOffset?: unknown; points?: unknown };
  if (typeof v.midiOffset !== "number" || !Number.isFinite(v.midiOffset))
    return null;
  if (!Array.isArray(v.points)) return null;
  const points: PitchPoint[] = [];
  for (const p of v.points as { ms?: unknown; pitch?: unknown }[]) {
    if (
      typeof p?.ms !== "number" ||
      typeof p.pitch !== "number" ||
      !Number.isFinite(p.ms) ||
      !Number.isFinite(p.pitch)
    )
      return null;
    points.push({ ms: p.ms, pitch: p.pitch });
  }
  return { midiOffset: v.midiOffset, points };
};

const sortedPoints = (points: readonly PitchPoint[]): readonly PitchPoint[] => {
  for (let i = 1; i < points.length; i++) {
    if ((points[i] as PitchPoint).ms < (points[i - 1] as PitchPoint).ms)
      return [...points].sort((a, b) => a.ms - b.ms);
  }
  return points;
};

/** Index of the first point at or after `ms` (points ascending). */
const lowerBound = (points: readonly PitchPoint[], ms: number): number => {
  let low = 0;
  let high = points.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((points[mid] as PitchPoint).ms < ms) low = mid + 1;
    else high = mid;
  }
  return low;
};

/** The point closest to `ms` within reach; of two equally close, the earlier. */
const nearestPoint = (
  points: readonly PitchPoint[],
  ms: number,
): PitchPoint | null => {
  const at = lowerBound(points, ms);
  const after = points[at];
  const before = points[at - 1];
  let best: PitchPoint | null = null;
  if (before && ms - before.ms <= POINT_REACH_MS) best = before;
  if (after && after.ms - ms <= POINT_REACH_MS) {
    if (!best || after.ms - ms < ms - best.ms) best = after;
  }
  return best;
};

/** Semitones between two pitch classes, the short way round (0..6). */
export const pitchClassDistance = (a: number, b: number): number => {
  const d = (((a - b) % 12) + 12) % 12;
  return Math.min(d, 12 - d);
};

export type Singability = {
  /** Hits / samples of the scoreable notes: how well what counts is hit. */
  treffer: number;
  /** Scoreable note time / total note time. */
  wertbarAnteil: number;
  /**
   * Hits / samples of ALL notes: time in a freestyle or rap note counts as
   * missed. The one number to compare runs by - a run cannot raise it by
   * declaring the hard notes freestyle.
   */
  singbarGesamt: number;
  trefferAnzahl: number;
  samplesWertbar: number;
  samplesGesamt: number;
  wertbarMs: number;
  gesamtMs: number;
  noten: number;
  notenWertbar: number;
};

/**
 * Sings the notes along to the original vocal the way the game would score
 * it. Every 10 ms inside a note (start, start + 10, ... while before the
 * end) one sample is taken. It is a hit when the nearest pitch point lies
 * within 10 ms of it and that point's pitch, rounded to the semitone, is at
 * most one semitone from the note's pitch after folding octaves. No point
 * within reach means the singer is silent there: a miss.
 */
export const scoreSingability = (
  notes: readonly TimedNote[],
  track: PitchTrack,
): Singability => {
  const points = sortedPoints(track.points);
  let trefferAnzahl = 0;
  let samplesWertbar = 0;
  let samplesGesamt = 0;
  let wertbarMs = 0;
  let gesamtMs = 0;
  let notenWertbar = 0;
  for (const note of notes) {
    const dauer = note.endMs - note.startMs;
    if (!(dauer > 0)) continue;
    const scoreable = isScoreable(note.kind);
    gesamtMs += dauer;
    if (scoreable) {
      wertbarMs += dauer;
      notenWertbar++;
    }
    for (let k = 0; note.startMs + k * SAMPLE_STEP_MS < note.endMs; k++) {
      samplesGesamt++;
      if (!scoreable) continue;
      samplesWertbar++;
      const point = nearestPoint(points, note.startMs + k * SAMPLE_STEP_MS);
      if (
        point &&
        pitchClassDistance(
          Math.round(point.pitch) + track.midiOffset,
          note.pitch,
        ) <= SEMITONE_TOLERANCE
      )
        trefferAnzahl++;
    }
  }
  const share = (part: number, whole: number): number =>
    whole > 0 ? part / whole : 0;
  return {
    treffer: share(trefferAnzahl, samplesWertbar),
    wertbarAnteil: share(wertbarMs, gesamtMs),
    singbarGesamt: share(trefferAnzahl, samplesGesamt),
    trefferAnzahl,
    samplesWertbar,
    samplesGesamt,
    wertbarMs,
    gesamtMs,
    noten: notes.filter((n) => n.endMs - n.startMs > 0).length,
    notenWertbar,
  };
};

/** Grid of the two activity tracks. */
export const FIT_GRID_MS = 16;
/** Shifts searched, to either side. */
export const FIT_MAX_SHIFT_MS = 3000;
/** A reference further off than this, with the gain below, does not fit. */
export const FIT_SHIFT_LIMIT_MS = 150;
export const FIT_MIN_GAIN = 0.03;

export type ReferenceFit = {
  /** Share of the reference's note time with a voice under it, as it is. */
  abdeckung0: number;
  /**
   * How far the reference lies from the audio, in ms. POSITIVE: the
   * reference's notes come LATER than the singing (its #GAP is too large by
   * this much); negative: they come earlier. Subtracting the value from the
   * reference's times makes it fit best. A multiple of 16 ms. Note the sign
   * is the opposite of Metrics.medianVersatzMs (ours minus reference): a
   * reference that is 800 ms late shows +800 here and about -800 there.
   */
  besterVersatzMs: number;
  /** The coverage after that correction. */
  abdeckungBest: number;
  /**
   * False only when the reference is clearly displaced: more than 150 ms
   * off AND at least 3 points of coverage to gain. Low coverage alone does
   * not count - that is a quiet or badly separated voice, not a shift.
   */
  passt: boolean;
};

/**
 * Checks whether a reference sits where the voice is. Two activity tracks
 * on a 16 ms grid: "a scoreable reference note is sounding" and "the voice
 * is present" (the cell nearest to each voiced frame). The coverage
 * for a shift is the share of note cells that meet a voice cell when the
 * reference is moved by it; all shifts of -3 s to +3 s are tried in grid
 * steps, and of equally good ones the smallest wins.
 */
export const checkReferenceFit = (
  notes: readonly TimedNote[],
  track: PitchTrack,
): ReferenceFit => {
  // One cell per voiced frame, the nearest. Marking every cell within some
  // reach instead would widen each sung stretch and bias the best shift
  // towards zero by a cell. Frames that follow each other directly (at most
  // one and a half cells apart) leave no hole between their cells, whatever
  // the model's frame distance rounds to.
  const voice = new Set<number>();
  let previous: PitchPoint | null = null;
  for (const p of sortedPoints(track.points)) {
    const cell = Math.round(p.ms / FIT_GRID_MS);
    const from =
      previous && p.ms - previous.ms <= 1.5 * FIT_GRID_MS
        ? Math.round(previous.ms / FIT_GRID_MS) + 1
        : cell;
    for (let i = Math.min(from, cell); i <= cell; i++) voice.add(i);
    previous = p;
  }
  const active = new Set<number>();
  for (const note of notes) {
    if (!isScoreable(note.kind)) continue;
    // Cell i stands for the time i * 16 ms; a note covers [start, end).
    const first = Math.ceil(note.startMs / FIT_GRID_MS);
    for (let i = first; i * FIT_GRID_MS < note.endMs; i++) active.add(i);
  }
  if (active.size === 0)
    return { abdeckung0: 0, besterVersatzMs: 0, abdeckungBest: 0, passt: true };

  const cells = [...active];
  // A reference that is `steps` cells late has its note cell i where the
  // voice was at cell i - steps.
  const covered = (steps: number): number => {
    let n = 0;
    for (const i of cells) if (voice.has(i - steps)) n++;
    return n;
  };
  const maxSteps = Math.floor(FIT_MAX_SHIFT_MS / FIT_GRID_MS);
  const zero = covered(0);
  let best = zero;
  let bestSteps = 0;
  // Outwards from zero and strictly greater only: among equals, the
  // smallest shift stays.
  for (let d = 1; d <= maxSteps; d++) {
    for (const steps of [d, -d]) {
      const n = covered(steps);
      if (n > best) {
        best = n;
        bestSteps = steps;
      }
    }
  }
  const abdeckung0 = zero / cells.length;
  const abdeckungBest = best / cells.length;
  const besterVersatzMs = bestSteps * FIT_GRID_MS;
  return {
    abdeckung0,
    besterVersatzMs,
    abdeckungBest,
    passt: !(
      Math.abs(besterVersatzMs) > FIT_SHIFT_LIMIT_MS &&
      abdeckungBest - abdeckung0 >= FIT_MIN_GAIN
    ),
  };
};
