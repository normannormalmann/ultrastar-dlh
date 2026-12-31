// src/core/create/singability.test.ts
import { describe, expect, it } from "bun:test";
import { parseReferenceTxt } from "./evaluate.ts";
import {
  checkReferenceFit,
  parsePitchTrack,
  type PitchTrack,
  pitchClassDistance,
  scoreSingability,
  type TimedNote,
  timedNotes,
} from "./singability.ts";

/** Voiced frames every `hop` ms over [from, to) at a constant pitch. */
const voice = (from: number, to: number, pitch: number, hop = 16) => {
  const points: { ms: number; pitch: number }[] = [];
  for (let ms = from; ms < to; ms += hop) points.push({ ms, pitch });
  return points;
};

const note = (
  startMs: number,
  endMs: number,
  pitch: number,
  kind: TimedNote["kind"] = ":",
): TimedNote => ({ startMs, endMs, pitch, kind });

const track = (points: { ms: number; pitch: number }[], midiOffset = 60): PitchTrack => ({
  midiOffset,
  points,
});

describe("parseReferenceTxt: length and type", () => {
  it("keeps the end and the type of every note", () => {
    // BPM 150 -> 100 ms per beat (four beats per BPM unit).
    const txt = ["#BPM:150", "#GAP:1000", ": 0 4 5 a", "* 4 2 7 b", "F 8 1 0 c", "R 10 3 2 d", "E"].join("\n");
    const song = parseReferenceTxt(txt);
    expect(song.syllables.map((s) => [s.onsetMs, s.endMs, s.kind])).toEqual([
      [1000, 1400, ":"],
      [1400, 1600, "*"],
      [1800, 1900, "F"],
      [2000, 2300, "R"],
    ]);
    expect(timedNotes(song)).toEqual([
      { startMs: 1000, endMs: 1400, pitch: 5, kind: ":" },
      { startMs: 1400, endMs: 1600, pitch: 7, kind: "*" },
      { startMs: 1800, endMs: 1900, pitch: 0, kind: "F" },
      { startMs: 2000, endMs: 2300, pitch: 2, kind: "R" },
    ]);
  });

  it("a syllable built by hand without an end has no length", () => {
    const notes = timedNotes({ bpm: 120, gap: 0, syllables: [{ syllable: "a", onsetMs: 500, pitch: 3 }] });
    expect(notes).toEqual([{ startMs: 500, endMs: 500, pitch: 3, kind: ":" }]);
    expect(scoreSingability(notes, track(voice(0, 1000, 3))).samplesGesamt).toBe(0);
  });
});

describe("pitchClassDistance", () => {
  it("is circular over the octave", () => {
    expect(pitchClassDistance(0, 0)).toBe(0);
    expect(pitchClassDistance(0, 12)).toBe(0);
    expect(pitchClassDistance(11, 0)).toBe(1);
    expect(pitchClassDistance(-1, 0)).toBe(1);
    expect(pitchClassDistance(0, 6)).toBe(6);
    expect(pitchClassDistance(-13, 12)).toBe(1);
    expect(pitchClassDistance(7, -24)).toBe(5);
  });
});

describe("scoreSingability", () => {
  it("a note pitch P and a point pitch P of the same file are the same semitone", () => {
    // Hand-made: the sidecar measured MIDI 67.2 (a G), so it writes the
    // point as 67.2 - 60 = 7.2 and the note as round(67.2) - 60 = 7.
    const pitch = track(voice(1000, 1400, 67.2 - 60, 10));
    const ours = timedNotes(parseReferenceTxt(["#BPM:150", "#GAP:1000", ": 0 4 7 la", "E"].join("\n")));
    const result = scoreSingability(ours, pitch);
    expect(result.samplesGesamt).toBe(40);
    expect(result.trefferAnzahl).toBe(40);
    expect(result.treffer).toBe(1);
    expect(result.singbarGesamt).toBe(1);
    expect(result.wertbarAnteil).toBe(1);
  });

  it("tolerates one semitone, not two", () => {
    const pitch = track(voice(0, 400, 7));
    expect(scoreSingability([note(0, 400, 8)], pitch).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 6)], pitch).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 9)], pitch).treffer).toBe(0);
    expect(scoreSingability([note(0, 400, 5)], pitch).treffer).toBe(0);
  });

  it("rounds the point to the semitone before comparing", () => {
    // 8.4 rounds to 8: one semitone from 7 is a hit. 8.6 rounds to 9: a miss.
    expect(scoreSingability([note(0, 400, 7)], track(voice(0, 400, 8.4))).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 7)], track(voice(0, 400, 8.6))).treffer).toBe(0);
  });

  it("ignores octaves, in the note and across the 0/11 seam", () => {
    const pitch = track(voice(0, 400, 7));
    expect(scoreSingability([note(0, 400, 7 + 12)], pitch).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 7 - 24)], pitch).treffer).toBe(1);
    // B (11) against C (0 of the next octave): one semitone apart.
    expect(scoreSingability([note(0, 400, 0)], track(voice(0, 400, 11))).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 11)], track(voice(0, 400, -12))).treffer).toBe(1);
  });

  it("a track with the older offset 48 means the same semitones", () => {
    // MIDI 67 is point pitch 19 at offset 48 and note pitch 7.
    expect(scoreSingability([note(0, 400, 7)], track(voice(0, 400, 19), 48)).treffer).toBe(1);
    expect(scoreSingability([note(0, 400, 9)], track(voice(0, 400, 19), 48)).treffer).toBe(0);
  });

  it("samples every 10 ms from the start, the end excluded", () => {
    expect(scoreSingability([note(0, 100, 0)], track([])).samplesGesamt).toBe(10);
    expect(scoreSingability([note(5, 96, 0)], track([])).samplesGesamt).toBe(10);
    expect(scoreSingability([note(0, 101, 0)], track([])).samplesGesamt).toBe(11);
  });

  it("no pitch point within 10 ms is a miss", () => {
    // One point at 100 ms: reaches the samples at 90, 100 and 110 only.
    const result = scoreSingability([note(0, 200, 4)], track([{ ms: 100, pitch: 4 }]));
    expect(result.samplesWertbar).toBe(20);
    expect(result.trefferAnzahl).toBe(3);
    // Just out of reach.
    expect(scoreSingability([note(0, 10, 4)], track([{ ms: 10.5, pitch: 4 }])).trefferAnzahl).toBe(0);
    expect(scoreSingability([note(0, 10, 4)], track([{ ms: 10, pitch: 4 }])).trefferAnzahl).toBe(1);
  });

  it("the nearest point decides, not any point within reach", () => {
    // Sample at 0: points at 2 ms (wrong pitch) and 9 ms (right pitch).
    const pitch = track([
      { ms: 2, pitch: 0 },
      { ms: 9, pitch: 6 },
    ]);
    expect(scoreSingability([note(0, 10, 6)], pitch).trefferAnzahl).toBe(0);
    expect(scoreSingability([note(0, 10, 0)], pitch).trefferAnzahl).toBe(1);
  });

  it("does not depend on the order of the points", () => {
    const points = voice(0, 400, 7);
    const forwards = scoreSingability([note(0, 400, 7)], track(points));
    const backwards = scoreSingability([note(0, 400, 7)], track([...points].reverse()));
    expect(backwards).toEqual(forwards);
  });

  it("freestyle and rap notes earn nothing and count as missed time", () => {
    const pitch = track(voice(0, 400, 7, 10));
    const result = scoreSingability(
      [note(0, 100, 7, ":"), note(100, 200, 7, "*"), note(200, 300, 7, "F"), note(300, 400, 7, "R")],
      pitch,
    );
    expect(result.treffer).toBe(1);
    expect(result.wertbarAnteil).toBe(0.5);
    expect(result.singbarGesamt).toBe(0.5);
    expect(result).toMatchObject({
      trefferAnzahl: 20,
      samplesWertbar: 20,
      samplesGesamt: 40,
      wertbarMs: 200,
      gesamtMs: 400,
      noten: 4,
      notenWertbar: 2,
    });
  });

  it("empty input gives zeros, never NaN", () => {
    const nothing = scoreSingability([], track([]));
    expect(nothing).toEqual({
      treffer: 0,
      wertbarAnteil: 0,
      singbarGesamt: 0,
      trefferAnzahl: 0,
      samplesWertbar: 0,
      samplesGesamt: 0,
      wertbarMs: 0,
      gesamtMs: 0,
      noten: 0,
      notenWertbar: 0,
    });
    const onlyFreestyle = scoreSingability([note(0, 100, 0, "F")], track(voice(0, 100, 0)));
    expect(onlyFreestyle.treffer).toBe(0);
    expect(onlyFreestyle.wertbarAnteil).toBe(0);
    expect(onlyFreestyle.singbarGesamt).toBe(0);
    // A note without length or with a negative one is no note.
    const broken = scoreSingability([note(100, 100, 0), note(200, 150, 0)], track(voice(0, 300, 0)));
    expect(broken.samplesGesamt).toBe(0);
    expect(broken.noten).toBe(0);
    expect(Object.values(broken).every((x) => Number.isFinite(x))).toBe(true);
  });
});

describe("parsePitchTrack", () => {
  it("reads what the sidecar writes", () => {
    expect(parsePitchTrack({ midiOffset: 60, points: [{ ms: 16, pitch: 7.25 }] })).toEqual({
      midiOffset: 60,
      points: [{ ms: 16, pitch: 7.25 }],
    });
  });
  it("refuses anything else", () => {
    expect(parsePitchTrack(null)).toBeNull();
    expect(parsePitchTrack({ points: [] })).toBeNull();
    expect(parsePitchTrack({ midiOffset: 60 })).toBeNull();
    expect(parsePitchTrack({ midiOffset: 60, points: [{ ms: "1", pitch: 2 }] })).toBeNull();
    expect(parsePitchTrack({ midiOffset: 60, points: [null] })).toBeNull();
  });
});

describe("checkReferenceFit", () => {
  // Sung phrases of uneven length and spacing, so that a shifted reference
  // cannot fall onto the next phrase and look just as good.
  const phrases: [number, number][] = [
    [1000, 1600],
    [2100, 2500],
    [3400, 4700],
    [5200, 5500],
    [6900, 8100],
    [9000, 9300],
    [10400, 11900],
  ];
  const sung = track(phrases.flatMap(([from, to]) => voice(from, to, 5)));
  const reference = (shiftMs: number): TimedNote[] =>
    phrases.map(([from, to]) => note(from + shiftMs, to + shiftMs, 5));

  it("a reference on the voice fits", () => {
    const fit = checkReferenceFit(reference(0), sung);
    expect(fit.besterVersatzMs).toBe(0);
    expect(fit.abdeckung0).toBeGreaterThan(0.95);
    expect(fit.abdeckungBest).toBe(fit.abdeckung0);
    expect(fit.passt).toBe(true);
  });

  it("sign: a reference whose notes come 800 ms LATE reports +800", () => {
    const fit = checkReferenceFit(reference(800), sung);
    expect(fit.besterVersatzMs).toBe(800);
    expect(fit.abdeckungBest).toBeGreaterThan(0.95);
    expect(fit.abdeckung0).toBeLessThan(0.6);
    expect(fit.passt).toBe(false);
  });

  it("sign: a reference whose notes come 800 ms EARLY reports -800", () => {
    const fit = checkReferenceFit(reference(-800), sung);
    expect(fit.besterVersatzMs).toBe(-800);
    expect(fit.passt).toBe(false);
  });

  it("subtracting the reported value from the note times repairs the reference", () => {
    const late = reference(1200);
    const fit = checkReferenceFit(late, sung);
    const repaired = late.map((n) => ({
      ...n,
      startMs: n.startMs - fit.besterVersatzMs,
      endMs: n.endMs - fit.besterVersatzMs,
    }));
    expect(checkReferenceFit(repaired, sung).besterVersatzMs).toBe(0);
  });

  it("finds a shift that is no multiple of the grid to the nearest cell", () => {
    const fit = checkReferenceFit(reference(2500), sung);
    expect(Math.abs(fit.besterVersatzMs - 2500)).toBeLessThanOrEqual(16);
    expect(fit.passt).toBe(false);
  });

  it("a small shift still fits: at most 150 ms is tolerated", () => {
    const fit = checkReferenceFit(reference(96), sung);
    expect(fit.besterVersatzMs).toBe(96);
    expect(fit.passt).toBe(true);
  });

  it("a large shift that gains less than 3 points still fits", () => {
    // A long held voice: moving the reference changes almost nothing.
    const held = track(voice(0, 20000, 5));
    const notes = [note(5000, 9000, 5), note(10000, 14000, 5)];
    const fit = checkReferenceFit(notes, held);
    expect(fit.besterVersatzMs).toBe(0);
    expect(fit.passt).toBe(true);
  });

  it("almost no voice under the reference is low coverage, not a misfit", () => {
    // The voice exists only under a sliver of the first phrase.
    const quiet = track(voice(1000, 1064, 5));
    const fit = checkReferenceFit(reference(0), quiet);
    expect(fit.abdeckung0).toBeLessThan(0.05);
    expect(fit.passt).toBe(true);
    // No voice at all: nothing to gain anywhere.
    const silent = checkReferenceFit(reference(0), track([]));
    expect(silent).toEqual({ abdeckung0: 0, besterVersatzMs: 0, abdeckungBest: 0, passt: true });
  });

  it("only scoreable notes are looked at", () => {
    const notes = [...reference(0), note(15000, 18000, 5, "F"), note(18000, 20000, 5, "R")];
    expect(checkReferenceFit(notes, sung)).toEqual(checkReferenceFit(reference(0), sung));
  });

  it("an empty reference fits and has no NaN", () => {
    expect(checkReferenceFit([], sung)).toEqual({
      abdeckung0: 0,
      besterVersatzMs: 0,
      abdeckungBest: 0,
      passt: true,
    });
    expect(checkReferenceFit([note(0, 500, 0, "F")], sung).passt).toBe(true);
  });

  it("works with frames 10 ms apart as well", () => {
    const fine = track(phrases.flatMap(([from, to]) => voice(from, to, 5, 10)));
    expect(checkReferenceFit(reference(0), fine).abdeckung0).toBeGreaterThan(0.95);
    expect(checkReferenceFit(reference(800), fine).besterVersatzMs).toBe(800);
  });
});
