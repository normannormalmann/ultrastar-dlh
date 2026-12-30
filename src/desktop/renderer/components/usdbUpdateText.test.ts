import { describe, expect, test } from "bun:test";
import type { UsdbFact } from "../../../core/library/usdbClassify.ts";
import type { UsdbResultRow } from "../../shared/ipcContract.ts";
import { codeText } from "../errorText.ts";
import { de } from "../i18n/de.ts";
import { en } from "../i18n/en.ts";
import { es } from "../i18n/es.ts";
import { rowHint, rowSentence } from "./usdbUpdateText.ts";

const row = (over: Partial<UsdbResultRow>): UsdbResultRow => ({
  key: "r/a#1",
  rootId: "r",
  relDir: "a",
  apiId: 1,
  artist: "A",
  title: "T",
  checkedAt: "2026-12-29T10:00:00.000Z",
  outcome: "classified",
  category: "content",
  facts: [],
  ...over,
});

/** A shift of every note by `ms`, as the check reports it at equal BPM. */
const shift = (ms: number): UsdbFact[] => [
  { code: "gapShift", ms },
  { code: "onsetShift", meanMs: ms, maxMs: Math.abs(ms) },
];

const sentence = (facts: UsdbFact[], over: Partial<UsdbResultRow> = {}) =>
  rowSentence(de, row({ facts, ...over }));

describe("what USDB changed, in one sentence", () => {
  test("a header is named in words, old and new value", () => {
    expect(sentence([{ code: "metadata", key: "YEAR", from: "1974", to: "1975" }])).toBe(
      "USDB hat das Erscheinungsjahr von 1974 auf 1975 geändert.",
    );
    expect(sentence([{ code: "metadata", key: "GENRE", to: "Pop" }])).toBe(
      "USDB hat das Genre (Pop) ergänzt.",
    );
    // A header the user removed belongs to the own-edits row only.
    expect(sentence([{ code: "localHeaderRemoved", key: "EDITION", to: "SingStar" }])).toBe(
      de.usdb.text.changedSomehow,
    );
    // A header of the timing: no raw values.
    expect(sentence([{ code: "timingHeader", key: "PREVIEWSTART", from: "30", to: "45" }])).toBe(
      "USDB hat den Vorschaustart geändert.",
    );
    // Unknown headers are not named by their raw key.
    expect(sentence([{ code: "metadata", key: "FOO", from: "a", to: "b" }])).toBe(
      "USDB hat eine weitere Angabe von a auf b geändert.",
    );
  });

  test("a shift of the whole song says earlier or later, in seconds", () => {
    expect(sentence(shift(-250))).toBe("USDB hat den Gesangseinsatz um 0,25 s vorverlegt.");
    expect(sentence(shift(500))).toBe("USDB hat den Gesangseinsatz um 0,5 s nach hinten verlegt.");
    // Another grid: the start of the notes counts, not the raw GAP.
    expect(
      sentence([
        { code: "bpm", from: 300, to: 600 },
        { code: "gapShift", ms: 40 },
        { code: "onsetShift", meanMs: -1250, maxMs: 1250 },
      ]),
    ).toBe("USDB hat den Gesangseinsatz um 1,25 s vorverlegt.");
    // Without paired notes the GAP is all there is.
    expect(sentence([{ code: "notesAdded", count: 2 }, { code: "gapShift", ms: 100 }])).toBe(
      "USDB hat den Gesangseinsatz um 0,1 s nach hinten verlegt und 2 Töne ergänzt.",
    );
    expect(rowSentence(en, row({ facts: shift(-250) }))).toBe(
      "USDB moved the vocals 0.25 s earlier.",
    );
    expect(rowSentence(es, row({ facts: shift(-250) }))).toBe(
      "USDB ha adelantado la voz 0,25 s.",
    );
  });

  test("an older gridOnly row tells no timing: the file keeps it", () => {
    expect(
      sentence(
        [
          { code: "bpm", from: 300, to: 600 },
          { code: "onsetShift", meanMs: -8, maxMs: 8 },
        ],
        { category: "gridOnly", unambiguous: true },
      ),
    ).toBe(de.usdb.text.changedSomehow);
  });

  test("timing changed in places", () => {
    expect(sentence([{ code: "onsetShift", meanMs: 3, maxMs: 1200 }])).toBe(
      "USDB hat das Timing an mehreren Stellen angepasst.",
    );
    expect(sentence([{ code: "notesMoved", count: 4 }])).toBe(
      "USDB hat das Timing an 4 Stellen angepasst.",
    );
    expect(sentence([{ code: "lengthChanged", count: 1 }])).toBe(
      "USDB hat 1 Ton verlängert oder verkürzt.",
    );
    // Under the tolerance: nothing to tell.
    expect(
      sentence([
        { code: "onsetShift", meanMs: 1, maxMs: 4 },
        { code: "metadata", key: "YEAR", to: "1975" },
      ]),
    ).toBe("USDB hat das Erscheinungsjahr (1975) ergänzt.");
  });

  test("lyrics, notes and line breaks", () => {
    expect(sentence([{ code: "syllableChanged", count: 1 }])).toBe(
      "USDB hat den Text an 1 Stelle korrigiert.",
    );
    expect(sentence([{ code: "pitchChanged", count: 3 }])).toBe("USDB hat 3 Töne geändert.");
    expect(sentence([{ code: "notesRemoved", count: 1 }])).toBe("USDB hat 1 Ton entfernt.");
    expect(sentence([{ code: "typeChanged", from: ":", to: "*", count: 2 }])).toBe(
      "USDB hat bei 2 Tönen die Notenart geändert (Normal → Golden).",
    );
    expect(sentence([{ code: "breaksMoved", count: 2 }])).toBe(
      "USDB hat die Zeilenumbrüche an 2 Stellen verschoben.",
    );
    expect(sentence([{ code: "errorFixed", issue: "endMarkerMissing" }])).toBe(
      `USDB hat einen Fehler behoben (${de.usdb.issue.endMarkerMissing}).`,
    );
  });

  test("several changes: at most three, then how many more", () => {
    expect(
      sentence([
        { code: "pitchChanged", count: 1 },
        { code: "syllableChanged", count: 2 },
      ]),
    ).toBe("USDB hat den Text an 2 Stellen korrigiert und 1 Ton geändert.");
    expect(
      sentence([
        ...shift(-250),
        { code: "syllableChanged", count: 2 },
        { code: "pitchChanged", count: 1 },
        { code: "notesAdded", count: 4 },
        { code: "metadata", key: "YEAR", from: "1974", to: "1975" },
      ]),
    ).toBe(
      "USDB hat den Gesangseinsatz um 0,25 s vorverlegt, den Text an 2 Stellen korrigiert, 1 Ton geändert und 2 weitere Änderungen gemacht.",
    );
    expect(
      rowSentence(
        en,
        row({
          facts: [
            { code: "pitchChanged", count: 1 },
            { code: "syllableChanged", count: 2 },
          ],
        }),
      ),
    ).toBe("USDB corrected the lyrics in 2 places and changed 1 note.");
  });

  test("what taking it over would cost is said after the change", () => {
    expect(
      sentence([
        { code: "pitchChanged", count: 1 },
        { code: "beatHeaderRounded", key: "MEDLEYSTARTBEAT", from: "10", to: "12" },
      ]),
    ).toBe(`USDB hat 1 Ton geändert. ${de.usdb.text.medleyShifts}`);
    expect(
      sentence([
        { code: "pitchChanged", count: 1 },
        { code: "errorAdded", issue: "noteOverlap" },
      ]),
    ).toBe(`USDB hat 1 Ton geändert. ${de.usdb.text.errorAdded(de.usdb.issue.noteOverlap)}`);
    expect(sentence([{ code: "localUnreadable" }])).toBe(de.usdb.text.localUnreadable);
    expect(sentence([])).toBe(de.usdb.text.changedSomehow);
  });
});

describe("songs the user changed too", () => {
  test("each side says what it changed", () => {
    expect(
      sentence([{ code: "pitchChanged", count: 1 }, ...shift(-250)], {
        category: "localEdited",
        sides: { local: [{ code: "pitchChanged", count: 1 }], remote: shift(-250) },
      }),
    ).toBe("Du hast 1 Ton geändert. USDB hat den Gesangseinsatz um 0,25 s vorverlegt.");
    expect(
      rowSentence(
        en,
        row({
          category: "localEdited",
          sides: { local: [{ code: "pitchChanged", count: 1 }], remote: shift(-250) },
        }),
      ),
    ).toBe("You changed 1 note. USDB moved the vocals 0.25 s earlier.");
  });

  test("a header changed on both sides names both values", () => {
    expect(
      sentence([{ code: "metadata", key: "YEAR", from: "2001", to: "2010" }], {
        category: "localEdited",
        sides: {
          local: [{ code: "metadata", key: "YEAR", from: "2000", to: "2001" }],
          remote: [{ code: "metadata", key: "YEAR", from: "2000", to: "2010" }],
        },
      }),
    ).toBe("Erscheinungsjahr: bei dir 2001, auf USDB 2010.");
    expect(
      sentence([{ code: "metadata", key: "GENRE", to: "Pop" }], {
        category: "localEdited",
      }),
    ).toBe(`${de.usdb.text.bothChanged} Genre: bei dir leer, auf USDB Pop.`);
  });

  test("a header only USDB changed belongs to USDB's side", () => {
    expect(
      sentence(
        [
          { code: "pitchChanged", count: 1 },
          { code: "metadata", key: "YEAR", from: "1974", to: "1975" },
          { code: "metadata", key: "GENRE", from: "Pop", to: "Rock" },
        ],
        {
          category: "localEdited",
          sides: {
            local: [
              { code: "pitchChanged", count: 1 },
              { code: "metadata", key: "GENRE", from: "Schlager", to: "Pop" },
            ],
            remote: [
              { code: "metadata", key: "YEAR", from: "1974", to: "1975" },
              { code: "metadata", key: "GENRE", from: "Schlager", to: "Rock" },
            ],
          },
        },
      ),
    ).toBe(
      "Du hast 1 Ton geändert. USDB hat das Erscheinungsjahr von 1974 auf 1975 geändert. Genre: bei dir Pop, auf USDB Rock.",
    );
  });

  test("a header the user removed and USDB changed names USDB's value", () => {
    const facts: UsdbFact[] = [{ code: "localHeaderRemoved", key: "GENRE", to: "Rock" }];
    const sides = {
      local: [],
      remote: [{ code: "metadata", key: "GENRE", from: "Pop", to: "Rock" }] satisfies UsdbFact[],
    };
    expect(sentence(facts, { category: "localEdited", sides })).toBe(
      "Du hast das Genre entfernt; auf USDB: Rock.",
    );
    expect(rowSentence(en, row({ category: "localEdited", facts, sides }))).toBe(
      "You removed the genre; on USDB: Rock.",
    );
    expect(
      sentence([{ code: "pitchChanged", count: 1 }, ...facts], {
        category: "localEdited",
        sides: { ...sides, local: [{ code: "pitchChanged", count: 1 }] },
      }),
    ).toBe("Du hast 1 Ton geändert. Du hast das Genre entfernt; auf USDB: Rock.");
  });

  test("without a baseline the sides are unknown", () => {
    expect(sentence([{ code: "pitchChanged", count: 1 }], { category: "localEdited" })).toBe(
      de.usdb.text.bothChanged,
    );
  });
});

describe("when the update matters", () => {
  test("a hint only for songs to look at", () => {
    expect(rowHint(de, row({ category: "timing", facts: shift(-250) }))).toBe(
      "Nur nötig, wenn der Song bei dir nicht synchron läuft.",
    );
    expect(
      rowHint(de, row({ category: "content", facts: [{ code: "syllableChanged", count: 1 }] })),
    ).toBe("Übernimm es, wenn du die Korrektur willst.");
    expect(
      rowHint(de, row({ category: "content", facts: [{ code: "pitchChanged", count: 1 }] })),
    ).toBe(de.usdb.text.hint.notes);
    expect(rowHint(de, row({ category: "metadataOnly", unambiguous: false }))).toBe(
      de.usdb.text.hint.metadata,
    );
    expect(rowHint(de, row({ category: "fixesErrors", unambiguous: false }))).toBe(
      "Übernimm es, wenn der Fehler bei dir auch behoben werden soll.",
    );
    expect(rowHint(de, row({ category: "metadataOnly", unambiguous: true }))).toBeNull();
    expect(rowHint(de, row({ category: "localEdited" }))).toBeNull();
  });
});

describe("plain words in every language", () => {
  const every: UsdbFact[] = [
    { code: "notesAdded", count: 38 },
    { code: "notesRemoved", count: 1 },
    { code: "pitchChanged", count: 12 },
    { code: "syllableChanged", count: 2 },
    { code: "breaksMoved", count: 3 },
    { code: "lengthChanged", count: 4 },
    { code: "notesMoved", count: 5 },
    { code: "typeChanged", from: "R", to: "F", count: 4 },
    { code: "gapShift", ms: 65 },
    { code: "onsetShift", meanMs: 3, maxMs: 1200 },
    { code: "bpm", from: 492, to: 328 },
    { code: "metadata", key: "YEAR", from: "1999", to: "2000" },
    { code: "timingHeader", key: "START", to: "12.5" },
    { code: "timingHeader", key: "GAP", from: "10", to: "20" },
    { code: "localHeaderRemoved", key: "GENRE", to: "Rock" },
    { code: "beatHeaderRounded", key: "MEDLEYSTARTBEAT", from: "1", to: "2" },
    { code: "beatHeaderDropped", key: "MEDLEYENDBEAT", from: "900" },
    { code: "errorFixed", issue: "endMarkerMissing" },
    { code: "errorAdded", issue: "noteOverlap" },
    { code: "localUnreadable" },
  ];
  const technical =
    /#|\bGAP\b|\bBPM\b|\bms\b|Raster|Einsätze|Metadaten|Kopfzeile|header|cabecera|metadat/i;
  /** Codes a refused action or a stored error row can carry. */
  const PANEL_CODES = [
    "usdbNoSong",
    "usdbLocalChanged",
    "fileLocked",
    "usdbVideoStartsLate",
    "usdbShiftUnsupported",
    "usdbVideoTooShort",
    "usdbNoVideoLink",
    "diskFull",
    "usdbRollbackIncomplete",
    "usdbMediaShared",
    "usdbRemoteUnreadable",
    "usdbSongFailed",
    "usdbSongUnavailable",
    "usdbUndoChangedSince",
    "editorOpen",
    "stemsRunning",
    "usdbUpdatesRunning",
    "usdbRequestsFailing",
    "downloadsRunning",
    "videoRepairRunning",
    "usdbLoginRequired",
  ];

  test("every error the panel can show reads without a technical word", () => {
    for (const t of [de, en, es])
      for (const code of PANEL_CODES) {
        const text = codeText(t, code, "usdbSongFailed");
        // Every code has a text of its own, not the generic fallback.
        expect((t.errors.code as Record<string, string>)[code]).toBe(text);
        expect(text).not.toMatch(technical);
      }
  });

  test("every fact reads without a technical word", () => {
    for (const t of [de, en, es])
      for (const fact of every) {
        for (const category of ["content", "localEdited"] as const) {
          const text = rowSentence(
            t,
            row({
              category,
              facts: [fact],
              ...(category === "localEdited" ? { sides: { local: [fact], remote: [fact] } } : {}),
            }),
          );
          expect(text.length).toBeGreaterThan(0);
          expect(text).not.toMatch(technical);
        }
      }
  });
});
