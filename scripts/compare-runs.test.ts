// scripts/compare-runs.test.ts
import { describe, expect, it } from "bun:test";
import type { Metrics } from "../src/core/create/evaluate.ts";
import type { ReferenceFit, Singability } from "../src/core/create/singability.ts";
import {
  formatiereBericht,
  type Lauf,
  liesAlle,
  metrikWert,
  parseNichtSchlechter,
  verketteBloecke,
  vergleicheLaeufe,
  type Zeile,
} from "./compare-runs.ts";

const basisMetrik: Metrics = {
  paare: 100,
  medianAbweichungMs: 40,
  p90AbweichungMs: 200,
  anteilUnter50ms: 0.3,
  anteilUnter100ms: 0.5,
  notenzahlDifferenz: -3,
  medianPitchOffset: 0,
  anteilPitchExakt: 0.4,
  medianVersatzMs: 30,
  driftProfil: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  anteilGepaart: 0.9,
  anteilUnter50msKalibriert: 0.37,
  anteilUnter100msKalibriert: 0.6,
  driftMsProSekunde: 0,
};

/** Eine Ergebniszeile mit erfundenem Song; nur die genannten Metriken weichen ab. */
const zeile = (name: string, m: Partial<Metrics> = {}, sekunden = 100): Zeile => ({
  name,
  songDir: `X:/korpus/${name}`,
  lrc: false,
  sekunden,
  interpolationsAnteil: 0.04,
  m: { ...basisMetrik, ...m },
});

const lauf = (songs: Zeile[], modelle: Record<string, string> = {}): Lauf => ({
  modelle,
  songs,
  fehlschlaege: [],
});

const optionen = {
  ausschluss: [] as string[],
  primaer: "anteilPitchExakt" as const,
  schwellePunkte: 5,
  seed: 1,
  ziehungen: 2000,
};

describe("vergleicheLaeufe: Paarung", () => {
  it("paart Songs ueber den Namen und rechnet die Differenz der Primaermetrik in Punkten", () => {
    const basis = lauf([zeile("A", { anteilPitchExakt: 0.3 }), zeile("B", { anteilPitchExakt: 0.4 })]);
    // Andere Reihenfolge im Arm: die Paarung darf nicht positional sein.
    const arm = lauf([zeile("B", { anteilPitchExakt: 0.5 }), zeile("A", { anteilPitchExakt: 0.4 })]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.songs).toBe(2);
    expect(ergebnis.differenzen.map((d) => [d.name, d.punkte])).toEqual([
      ["A", 10],
      ["B", 10],
    ]);
    expect(ergebnis.mittelPunkte).toBeCloseTo(10, 6);
  });

  it("laesst Songs der Ausschlussliste in beiden Armen weg", () => {
    const basis = lauf([zeile("A", { anteilPitchExakt: 0.3 }), zeile("Raus", { anteilPitchExakt: 0.0 })]);
    const arm = lauf([zeile("A", { anteilPitchExakt: 0.4 }), zeile("Raus", { anteilPitchExakt: 0.9 })]);

    const ergebnis = vergleicheLaeufe(basis, arm, { ...optionen, ausschluss: ["Raus"] });

    expect(ergebnis.songs).toBe(1);
    expect(ergebnis.ausgeschlossen).toEqual(["Raus"]);
    expect(ergebnis.mittelPunkte).toBeCloseTo(10, 6);
  });

  it("meldet Songs, die nur in einem Arm liegen, und zaehlt sie nicht", () => {
    const basis = lauf([zeile("A"), zeile("NurBasis")]);
    const arm = lauf([zeile("A"), zeile("NurArm")]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.songs).toBe(1);
    expect(ergebnis.ungepaart).toEqual({ basis: ["NurBasis"], arm: ["NurArm"] });
  });
});

describe("vergleicheLaeufe: Gueltigkeitswaechter", () => {
  it("erklaert den Lauf fuer ungueltig, wenn eine Zeitmetrik je Song nicht exakt gleich bleibt", () => {
    const basis = lauf([zeile("A"), zeile("B", { anteilUnter50ms: 0.3 })]);
    const arm = lauf([zeile("A"), zeile("B", { anteilUnter50ms: 0.31 })]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.entscheidung).toBe("ungueltig");
    expect(ergebnis.waechterVerletzungen).toEqual([
      { name: "B", metrik: "anteilUnter50ms", basis: 0.3, arm: 0.31 },
    ]);
  });

  it("prueft alle vier Waechter: <50 ms, <100 ms, gepaart, Notenzahl", () => {
    const basis = lauf([
      zeile("A", { anteilUnter100ms: 0.5 }),
      zeile("B", { anteilGepaart: 0.9 }),
      zeile("C", { notenzahlDifferenz: -3 }),
    ]);
    const arm = lauf([
      zeile("A", { anteilUnter100ms: 0.51 }),
      zeile("B", { anteilGepaart: 0.91 }),
      zeile("C", { notenzahlDifferenz: -2 }),
    ]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.waechterVerletzungen.map((v) => v.metrik)).toEqual([
      "anteilUnter100ms",
      "anteilGepaart",
      "notenzahlDifferenz",
    ]);
  });

  it("nennt ein abweichendes LRC-Flag als eigenen Waechter: andere Anker, anderes Alignment", () => {
    // Gemessen am 29.10.2026: LRCLIB antwortete im Basislauf fuer einen Song
    // nicht, im Arm dann doch. Die Zeitmetriken wanderten mit, aber die
    // Ursache stand nicht im Bericht.
    const basis = lauf([{ ...zeile("A"), lrc: false }]);
    const arm = lauf([{ ...zeile("A"), lrc: true }]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.entscheidung).toBe("ungueltig");
    expect(ergebnis.waechterVerletzungen).toEqual([{ name: "A", metrik: "lrc", basis: 0, arm: 1 }]);
    expect(formatiereBericht(ergebnis, basis, arm, optionen)).toContain("lrc 0 -> 1");
  });

  it("prueft nur die angegebenen Waechter, wenn ein Arm das Alignment selbst veraendert", () => {
    // Ein LRC-Arm aendert Zeitmetriken und lrc-Flag absichtlich; dann sind
    // nur Paarung und Notenzahl noch Waechter.
    const basis = lauf([{ ...zeile("A", { anteilUnter50ms: 0.3 }), lrc: false }]);
    const arm = lauf([{ ...zeile("A", { anteilUnter50ms: 0.4 }), lrc: true }]);

    const ergebnis = vergleicheLaeufe(basis, arm, {
      ...optionen,
      waechter: ["anteilGepaart", "notenzahlDifferenz"],
    });

    expect(ergebnis.waechterVerletzungen).toEqual([]);
    expect(ergebnis.entscheidung).not.toBe("ungueltig");
  });

  it("bleibt gueltig, wenn die Waechter gleich sind und nur die Tonhoehe sich aendert", () => {
    const basis = lauf([zeile("A", { anteilPitchExakt: 0.3 })]);
    const arm = lauf([zeile("A", { anteilPitchExakt: 0.5, medianPitchOffset: 1 })]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.waechterVerletzungen).toEqual([]);
    expect(ergebnis.entscheidung).not.toBe("ungueltig");
  });
});

describe("vergleicheLaeufe: Entscheidung", () => {
  const paar = (name: string, basisAnteil: number, armAnteil: number) =>
    [zeile(name, { anteilPitchExakt: basisAnteil }), zeile(name, { anteilPitchExakt: armAnteil })] as const;

  const laeufe = (paare: (readonly [Zeile, Zeile])[]): [Lauf, Lauf] => [
    lauf(paare.map((p) => p[0])),
    lauf(paare.map((p) => p[1])),
  ];

  it("uebernimmt, wenn das Mittel die Schwelle erreicht und das KI die 0 ausschliesst", () => {
    const [basis, arm] = laeufe(
      Array.from({ length: 10 }, (_, i) => paar(`S${i}`, 0.4, 0.48)),
    );

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.mittelPunkte).toBeCloseTo(8, 6);
    expect(ergebnis.ki[0]).toBeGreaterThan(0);
    expect(ergebnis.entscheidung).toBe("uebernehmen");
  });

  it("verwirft, wenn das Mittel unter der Schwelle liegt, auch bei sicherem Effekt", () => {
    const [basis, arm] = laeufe(
      Array.from({ length: 10 }, (_, i) => paar(`S${i}`, 0.4, 0.43)),
    );

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.mittelPunkte).toBeCloseTo(3, 6);
    expect(ergebnis.ki[0]).toBeGreaterThan(0);
    expect(ergebnis.entscheidung).toBe("verworfen");
  });

  it("verwirft, wenn das Mittel ueber der Schwelle liegt, das KI aber die 0 enthaelt", () => {
    // Ein Ausreisser traegt das Mittel ueber die Schwelle (+6), die anderen
    // vier Songs werden schlechter. Bootstrap-Ziehungen ohne den Ausreisser
    // liegen unter 0, also enthaelt das KI die 0.
    const [basis, arm] = laeufe([
      paar("Ausreisser", 0.4, 0.8),
      paar("B", 0.4, 0.38),
      paar("C", 0.4, 0.38),
      paar("D", 0.4, 0.38),
      paar("E", 0.4, 0.36),
    ]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.mittelPunkte).toBeCloseTo(6, 6);
    expect(ergebnis.ki[0]).toBeLessThanOrEqual(0);
    expect(ergebnis.entscheidung).toBe("verworfen");
  });

  it("liefert bei gleichem Seed dasselbe KI und bei anderem Seed ein anderes", () => {
    const [basis, arm] = laeufe(
      Array.from({ length: 12 }, (_, i) => paar(`S${i}`, 0.4, 0.4 + (i % 3) * 0.05)),
    );

    const a = vergleicheLaeufe(basis, arm, { ...optionen, seed: 7 });
    const b = vergleicheLaeufe(basis, arm, { ...optionen, seed: 7 });
    const c = vergleicheLaeufe(basis, arm, { ...optionen, seed: 8 });

    expect(a.ki).toEqual(b.ki);
    expect(a.ki).not.toEqual(c.ki);
    expect(a.ki[0]).toBeLessThanOrEqual(a.mittelPunkte);
    expect(a.ki[1]).toBeGreaterThanOrEqual(a.mittelPunkte);
  });

  it("ist ungueltig, bevor die Schwelle ueberhaupt geprueft wird", () => {
    const basis = lauf(Array.from({ length: 10 }, (_, i) => zeile(`S${i}`, { anteilPitchExakt: 0.4 })));
    const arm = lauf(
      Array.from({ length: 10 }, (_, i) =>
        zeile(`S${i}`, { anteilPitchExakt: 0.5, anteilGepaart: i === 3 ? 0.91 : 0.9 }),
      ),
    );

    expect(vergleicheLaeufe(basis, arm, optionen).entscheidung).toBe("ungueltig");
  });
});

describe("vergleicheLaeufe: Sekundaeres und Hinweise", () => {
  it("meldet Laufzeit je Song und die Streuung des Pitch-Versatzes je Arm", () => {
    const basis = lauf([
      zeile("A", { medianPitchOffset: 0 }, 100),
      zeile("B", { medianPitchOffset: 0 }, 300),
    ]);
    const arm = lauf([
      zeile("A", { medianPitchOffset: -2 }, 50),
      zeile("B", { medianPitchOffset: 2 }, 70),
    ]);

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.sekundaer.sekundenJeSong).toEqual({ basis: 200, arm: 60 });
    // Stichproben-Standardabweichung: Basis 0, Arm sqrt(((−2)² + 2²) / 1) = 2.83
    expect(ergebnis.sekundaer.pitchOffsetStreuung.basis).toBeCloseTo(0, 6);
    expect(ergebnis.sekundaer.pitchOffsetStreuung.arm).toBeCloseTo(Math.sqrt(8), 6);
  });

  it("weist auf Songs mit Editions-Versatz ueber 2 s hin, die nicht ausgeschlossen sind", () => {
    const basis = lauf([
      zeile("Ok", { medianVersatzMs: 30 }),
      zeile("FalscheEdition", { medianVersatzMs: -2300 }),
      zeile("Raus", { medianVersatzMs: 5000 }),
    ]);
    const arm = lauf(basis.songs.map((z) => ({ ...z })));

    const ergebnis = vergleicheLaeufe(basis, arm, { ...optionen, ausschluss: ["Raus"] });

    expect(ergebnis.editionsHinweise).toEqual([
      { name: "FalscheEdition", medianVersatzMs: -2300, driftMsProSekunde: 0 },
    ]);
  });

  it("weist auch auf Tempo-Drift ueber 2 ms/s hin: das Audio ist eine andere Edition", () => {
    const basis = lauf([zeile("Ok", { driftMsProSekunde: 0.5 }), zeile("Schneller", { driftMsProSekunde: 3.6 })]);
    const arm = lauf(basis.songs.map((z) => ({ ...z })));

    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    expect(ergebnis.editionsHinweise).toEqual([
      { name: "Schneller", medianVersatzMs: 30, driftMsProSekunde: 3.6 },
    ]);
    expect(formatiereBericht(ergebnis, basis, arm, optionen)).toContain("3.6 ms/s");
  });
});

describe("verketteBloecke", () => {
  it("haengt die Songs mehrerer Bloecke aneinander und behaelt die Fehlschlaege", () => {
    const block1 = { ...lauf([zeile("A")]), fehlschlaege: [{ name: "F", songDir: "x", fehler: "kein Audio" }] };
    const block2 = lauf([zeile("B"), zeile("C")]);

    const ganz = verketteBloecke([block1, block2]);

    expect(ganz.songs.map((z) => z.name)).toEqual(["A", "B", "C"]);
    expect(ganz.fehlschlaege.map((f) => f.name)).toEqual(["F"]);
  });

  it("lehnt Bloecke ab, die denselben Song zweimal enthalten", () => {
    expect(() => verketteBloecke([lauf([zeile("A")]), lauf([zeile("A")])])).toThrow(/A/);
  });

  it("lehnt Bloecke ab, die mit verschiedenen Modellen gemessen wurden", () => {
    const b1 = lauf([zeile("A")], { pitch: "swift-f0" });
    const b2 = lauf([zeile("B")], { pitch: "torchcrepe-full" });
    expect(() => verketteBloecke([b1, b2])).toThrow(/pitch/);
  });
});

describe("formatiereBericht", () => {
  it("nennt Entscheidung, Mittel, KI und die Waechter-Verletzungen im Klartext", () => {
    const basis = lauf([zeile("A", { anteilPitchExakt: 0.4 })], { pitch: "swift-f0" });
    const arm = lauf([zeile("A", { anteilPitchExakt: 0.5, anteilUnter50ms: 0.31 })], { pitch: "torchcrepe-full" });
    const ergebnis = vergleicheLaeufe(basis, arm, optionen);

    const text = formatiereBericht(ergebnis, basis, arm, optionen);

    expect(text).toContain("UNGUELTIG");
    expect(text).toContain("anteilUnter50ms");
    expect(text).toContain("swift-f0");
    expect(text).toContain("torchcrepe-full");
    expect(text).toMatch(/\+10[.,]0/);
  });
});

/** A singability result in which only the three shares matter. */
const singbar = (singbarGesamt: number, treffer = singbarGesamt, wertbarAnteil = 1): Singability => ({
  treffer,
  wertbarAnteil,
  singbarGesamt,
  trefferAnzahl: 0,
  samplesWertbar: 0,
  samplesGesamt: 0,
  wertbarMs: 0,
  gesamtMs: 0,
  noten: 0,
  notenWertbar: 0,
});

const passend: ReferenceFit = { abdeckung0: 0.8, besterVersatzMs: 0, abdeckungBest: 0.8, passt: true };
const verschoben = (ms: number): ReferenceFit => ({
  abdeckung0: 0.4,
  besterVersatzMs: ms,
  abdeckungBest: 0.8,
  passt: false,
});

/** A row as the current evaluation writes it. */
const neu = (
  name: string,
  extra: Partial<Zeile> = {},
  m: Partial<Metrics> = {},
): Zeile => ({
  ...zeile(name, m),
  language: "en",
  anteilOhneTonhoehe: 0.1,
  singbar: singbar(0.6),
  singbarReferenz: singbar(0.7),
  referenz: passend,
  ...extra,
});

const zeitArm = { ...optionen, primaer: "m.anteilUnter100ms", waechter: ["anteilGepaart", "notenzahlDifferenz"] as const };

describe("metrikWert: metrics by path", () => {
  const z = neu("A", { singbar: singbar(0.61, 0.9, 0.7) }, { anteilUnter100ms: 0.55 });

  it("reads a dotted path into the row", () => {
    expect(metrikWert(z, "m.anteilUnter100ms")).toBe(0.55);
    expect(metrikWert(z, "singbar.singbarGesamt")).toBe(0.61);
    expect(metrikWert(z, "singbar.treffer")).toBe(0.9);
    expect(metrikWert(z, "singbarReferenz.singbarGesamt")).toBe(0.7);
    expect(metrikWert(z, "referenz.besterVersatzMs")).toBe(0);
  });

  it("a bare name still means a timing metric, then a field of the row", () => {
    expect(metrikWert(z, "anteilUnter100ms")).toBe(0.55);
    expect(metrikWert(z, "anteilOhneTonhoehe")).toBe(0.1);
    expect(metrikWert(z, "sekunden")).toBe(100);
    expect(metrikWert(z, "lrc")).toBe(0);
  });

  it("is undefined, not 0, for what a row does not have", () => {
    const alt = zeile("Alt");
    expect(metrikWert(alt, "singbar.singbarGesamt")).toBeUndefined();
    expect(metrikWert(alt, "anteilOhneTonhoehe")).toBeUndefined();
    expect(metrikWert(alt, "m.gibtEsNicht")).toBeUndefined();
    expect(metrikWert(alt, "name")).toBeUndefined();
    expect(metrikWert(alt, "m.driftProfil")).toBeUndefined();
    expect(metrikWert(alt, "m.anteilUnter100ms.x")).toBeUndefined();
  });
});

describe("vergleicheLaeufe: primary metric by path", () => {
  it("the old bare name and the path give the same comparison", () => {
    const basis = lauf([neu("A", {}, { anteilUnter100ms: 0.5 }), neu("B", {}, { anteilUnter100ms: 0.4 })]);
    const arm = lauf([neu("A", {}, { anteilUnter100ms: 0.6 }), neu("B", {}, { anteilUnter100ms: 0.5 })]);
    const perPfad = vergleicheLaeufe(basis, arm, zeitArm);
    const perName = vergleicheLaeufe(basis, arm, { ...zeitArm, primaer: "anteilUnter100ms" });
    expect(perPfad.differenzen).toEqual(perName.differenzen);
    expect(perPfad.mittelPunkte).toBeCloseTo(10, 6);
    expect(perPfad.ki).toEqual(perName.ki);
    expect(perPfad.entscheidung).toBe(perName.entscheidung);
  });

  it("takes a singability score as the primary metric", () => {
    const paare = Array.from({ length: 10 }, (_, i) => `S${i}`);
    const basis = lauf(paare.map((n) => neu(n, { singbar: singbar(0.5) })));
    const arm = lauf(paare.map((n) => neu(n, { singbar: singbar(0.54) })));
    const ergebnis = vergleicheLaeufe(basis, arm, {
      ...zeitArm,
      primaer: "singbar.singbarGesamt",
      schwellePunkte: 3,
    });
    expect(ergebnis.mittelPunkte).toBeCloseTo(4, 6);
    expect(ergebnis.entscheidung).toBe("uebernehmen");
    expect(vergleicheLaeufe(basis, arm, { ...zeitArm, primaer: "singbar.singbarGesamt", schwellePunkte: 5 }).entscheidung).toBe(
      "verworfen",
    );
  });

  it("leaves out and names pairs in which one run lacks the primary metric", () => {
    const basis = lauf([neu("Neu", { singbar: singbar(0.5) }), zeile("Alt")]);
    const arm = lauf([neu("Neu", { singbar: singbar(0.6) }), neu("Alt")]);
    const ergebnis = vergleicheLaeufe(basis, arm, { ...zeitArm, primaer: "singbar.singbarGesamt" });
    expect(ergebnis.songs).toBe(1);
    expect(ergebnis.differenzen.map((d) => d.name)).toEqual(["Neu"]);
    expect(ergebnis.ohnePrimaer).toEqual(["Alt"]);
    expect(formatiereBericht(ergebnis, basis, arm, { ...zeitArm, primaer: "singbar.singbarGesamt" })).toContain(
      "Ohne singbar.singbarGesamt",
    );
  });

  it("is invalid, not rejected, when no pair has the primary metric at all", () => {
    const basis = lauf([zeile("A"), zeile("B")]);
    const arm = lauf([zeile("A"), zeile("B")]);
    const opt = { ...zeitArm, primaer: "singbar.singbarGesammt" };
    const ergebnis = vergleicheLaeufe(basis, arm, opt);
    expect(ergebnis.entscheidung).toBe("ungueltig");
    expect(ergebnis.gruende.join(" ")).toContain("singbar.singbarGesammt");
    expect(formatiereBericht(ergebnis, basis, arm, opt)).toContain("Grund: Primaermetrik singbar.singbarGesammt");
  });
});

describe("vergleicheLaeufe: nicht-schlechter guards", () => {
  const namen = Array.from({ length: 10 }, (_, i) => `S${i}`);
  /** Timing rises by 8 points in every song; singability moves by `delta`. */
  const laeufe = (delta: number): [Lauf, Lauf] => [
    lauf(namen.map((n) => neu(n, { singbar: singbar(0.6) }, { anteilUnter100ms: 0.5 }))),
    lauf(namen.map((n) => neu(n, { singbar: singbar(0.6 + delta) }, { anteilUnter100ms: 0.58 }))),
  ];
  const regel = { ...zeitArm, nichtSchlechter: [{ metrik: "singbar.singbarGesamt", punkte: 1 }] };

  it("passes when the guarded metric holds or rises", () => {
    for (const delta of [0, 0.05, -0.005]) {
      const [basis, arm] = laeufe(delta);
      const ergebnis = vergleicheLaeufe(basis, arm, regel);
      expect(ergebnis.nichtSchlechter[0]?.verletzt).toBe(false);
      expect(ergebnis.entscheidung).toBe("uebernehmen");
    }
  });

  it("a fall of exactly the allowed points still passes", () => {
    const [basis, arm] = laeufe(-0.01);
    const ergebnis = vergleicheLaeufe(basis, arm, regel);
    expect(ergebnis.nichtSchlechter[0]?.differenzPunkte).toBeCloseTo(-1, 6);
    expect(ergebnis.nichtSchlechter[0]?.verletzt).toBe(false);
    expect(ergebnis.entscheidung).toBe("uebernehmen");
  });

  it("rejects the arm when the mean falls further, although the primary metric won", () => {
    const [basis, arm] = laeufe(-0.02);
    const ergebnis = vergleicheLaeufe(basis, arm, regel);
    expect(ergebnis.mittelPunkte).toBeCloseTo(8, 6);
    expect(ergebnis.nichtSchlechter).toEqual([
      {
        metrik: "singbar.singbarGesamt",
        grenzePunkte: 1,
        songs: 10,
        basis: expect.closeTo(0.6, 9),
        arm: expect.closeTo(0.58, 9),
        differenzPunkte: expect.closeTo(-2, 6),
        verletzt: true,
      },
    ]);
    expect(ergebnis.entscheidung).toBe("verworfen");
    expect(ergebnis.gruende.join(" ")).toContain("singbar.singbarGesamt faellt um 2.0 Punkte");
    const text = formatiereBericht(ergebnis, basis, arm, regel);
    expect(text).toContain("VERLETZT");
    expect(text).toContain("Grund: singbar.singbarGesamt faellt um 2.0 Punkte");
    expect(text).toContain("ENTSCHEIDUNG: VERWORFEN");
  });

  it("judges the mean, not single songs: one bad song within the allowance passes", () => {
    const basis = lauf(namen.map((n) => neu(n, { singbar: singbar(0.6) }, { anteilUnter100ms: 0.5 })));
    const arm = lauf(
      namen.map((n, i) => neu(n, { singbar: singbar(i === 0 ? 0.52 : 0.6) }, { anteilUnter100ms: 0.58 })),
    );
    // One song loses 8 points: the mean loses 0.8.
    expect(vergleicheLaeufe(basis, arm, regel).entscheidung).toBe("uebernehmen");
  });

  it("takes a timing metric as guard, by path, and several guards at once", () => {
    const basis = lauf(namen.map((n) => neu(n, { singbar: singbar(0.5) }, { anteilUnter100ms: 0.5 })));
    const arm = lauf(namen.map((n) => neu(n, { singbar: singbar(0.56) }, { anteilUnter100ms: 0.47 })));
    const opt = {
      ...zeitArm,
      primaer: "singbar.singbarGesamt",
      schwellePunkte: 3,
      nichtSchlechter: [
        { metrik: "m.anteilUnter100ms", punkte: 1 },
        { metrik: "singbar.wertbarAnteil", punkte: 0 },
      ],
    };
    const ergebnis = vergleicheLaeufe(basis, arm, opt);
    expect(ergebnis.nichtSchlechter.map((n) => [n.metrik, n.verletzt])).toEqual([
      ["m.anteilUnter100ms", true],
      ["singbar.wertbarAnteil", false],
    ]);
    expect(ergebnis.entscheidung).toBe("verworfen");
    expect(vergleicheLaeufe(basis, arm, { ...opt, nichtSchlechter: [{ metrik: "m.anteilUnter100ms", punkte: 3 }] }).entscheidung).toBe(
      "uebernehmen",
    );
  });

  it("a guard no pair has cannot be checked: invalid, and it says why", () => {
    const basis = lauf(namen.map((n) => zeile(n, { anteilUnter100ms: 0.5 })));
    const arm = lauf(namen.map((n) => zeile(n, { anteilUnter100ms: 0.58 })));
    const ergebnis = vergleicheLaeufe(basis, arm, regel);
    expect(ergebnis.nichtSchlechter[0]).toMatchObject({ songs: 0, verletzt: false });
    expect(ergebnis.entscheidung).toBe("ungueltig");
    expect(formatiereBericht(ergebnis, basis, arm, regel)).toContain("NICHT PRUEFBAR");
  });

  it("an exact-equality guard still comes first: invalid before rejected", () => {
    const [basis, arm] = laeufe(-0.05);
    (arm.songs[0] as Zeile).m = { ...(arm.songs[0] as Zeile).m, anteilGepaart: 0.5 };
    expect(vergleicheLaeufe(basis, arm, regel).entscheidung).toBe("ungueltig");
  });

  it("without such guards the decision is what it was", () => {
    const [basis, arm] = laeufe(-0.3);
    const ergebnis = vergleicheLaeufe(basis, arm, zeitArm);
    expect(ergebnis.nichtSchlechter).toEqual([]);
    expect(ergebnis.entscheidung).toBe("uebernehmen");
  });

  it("parses metric:points from the command line", () => {
    expect(parseNichtSchlechter("singbar.singbarGesamt:1")).toEqual({ metrik: "singbar.singbarGesamt", punkte: 1 });
    expect(parseNichtSchlechter("m.anteilUnter100ms:0.5")).toEqual({ metrik: "m.anteilUnter100ms", punkte: 0.5 });
    expect(parseNichtSchlechter("x:0")).toEqual({ metrik: "x", punkte: 0 });
    for (const falsch of ["singbar.singbarGesamt", "x:", ":1", "x:abc", "x:-1"])
      expect(() => parseNichtSchlechter(falsch)).toThrow(/nicht-schlechter/);
  });

  it("collects a repeated flag", () => {
    const argv = ["--basis", "a.json", "--nicht-schlechter", "x:1", "--arm", "b.json", "--nicht-schlechter", "y:2"];
    expect(liesAlle(argv, "--nicht-schlechter")).toEqual(["x:1", "y:2"]);
    expect(liesAlle(argv, "--gibt-es-nicht")).toEqual([]);
  });
});

describe("vergleicheLaeufe: references that do not fit", () => {
  const basis = lauf([
    neu("Gut", {}, { anteilUnter100ms: 0.5 }),
    neu("Spaet", { referenz: verschoben(816) }, { anteilUnter100ms: 0.1 }),
    neu("Frueh", { referenz: verschoben(-2496) }, { anteilUnter100ms: 0.0 }),
    zeile("Alt", { anteilUnter100ms: 0.5 }),
  ]);
  // The arm happens to judge the references differently; only the basis counts.
  const arm = lauf([
    neu("Gut", { referenz: verschoben(400) }, { anteilUnter100ms: 0.6 }),
    neu("Spaet", { referenz: passend }, { anteilUnter100ms: 0.9 }),
    neu("Frueh", {}, { anteilUnter100ms: 0.9 }),
    zeile("Alt", { anteilUnter100ms: 0.6 }),
  ]);

  it("leaves them out of the paired comparison, by the basis run's verdict", () => {
    const ergebnis = vergleicheLaeufe(basis, arm, zeitArm);
    expect(ergebnis.differenzen.map((d) => d.name)).toEqual(["Gut", "Alt"]);
    expect(ergebnis.mittelPunkte).toBeCloseTo(10, 6);
    expect(ergebnis.referenzUnpassend).toEqual([
      { name: "Spaet", besterVersatzMs: 816, abdeckung0: 0.4, abdeckungBest: 0.8 },
      { name: "Frueh", besterVersatzMs: -2496, abdeckung0: 0.4, abdeckungBest: 0.8 },
    ]);
    // Left out on purpose is not "only in one run".
    expect(ergebnis.ungepaart).toEqual({ basis: [], arm: [] });
  });

  it("rows of an older file without the check count as fitting, and are counted", () => {
    const ergebnis = vergleicheLaeufe(basis, arm, zeitArm);
    expect(ergebnis.ohneReferenzpruefung).toBe(1);
    const text = formatiereBericht(ergebnis, basis, arm, zeitArm);
    expect(text).toContain("Ohne Referenzpruefung (aeltere Ergebnisdatei, gelten als passend): 1");
    expect(text).toContain("Spaet: Referenz 816 ms zu spaet (Versatz +816 ms, Abdeckung 40% -> 80%)");
    expect(text).toContain("Frueh: Referenz 2496 ms zu frueh (Versatz -2496 ms");
  });

  it("--alle-referenzen turns the filter off", () => {
    const opt = { ...zeitArm, alleReferenzen: true };
    const ergebnis = vergleicheLaeufe(basis, arm, opt);
    expect(ergebnis.differenzen.map((d) => d.name)).toEqual(["Gut", "Spaet", "Frueh", "Alt"]);
    expect(ergebnis.referenzUnpassend).toEqual([]);
    expect(ergebnis.mittelPunkte).toBeCloseTo((10 + 80 + 90 + 10) / 4, 6);
    expect(formatiereBericht(ergebnis, basis, arm, opt)).toContain("Referenzpruefung abgeschaltet");
  });

  it("a song on the exclusion list is listed there, not as a misfit", () => {
    const ergebnis = vergleicheLaeufe(basis, arm, { ...zeitArm, ausschluss: ["Spaet"] });
    expect(ergebnis.ausgeschlossen).toEqual(["Spaet"]);
    expect(ergebnis.referenzUnpassend.map((r) => r.name)).toEqual(["Frueh"]);
  });

  it("old files only: nothing is left out and all are counted as unchecked", () => {
    const b = lauf([zeile("A"), zeile("B")]);
    const a = lauf([zeile("A"), zeile("B")]);
    const ergebnis = vergleicheLaeufe(b, a, optionen);
    expect(ergebnis.songs).toBe(2);
    expect(ergebnis.referenzUnpassend).toEqual([]);
    expect(ergebnis.ohneReferenzpruefung).toBe(2);
  });
});

describe("vergleicheLaeufe: per language and the standing means", () => {
  const basis = lauf([
    neu("E1", { language: "en" }, { anteilUnter100ms: 0.5 }),
    neu("E2", { language: "en" }, { anteilUnter100ms: 0.7 }),
    neu("D1", { language: "de" }, { anteilUnter100ms: 0.4 }),
    zeile("Alt", { anteilUnter100ms: 0.2 }),
  ]);
  const arm = lauf([
    neu("E1", { language: "en" }, { anteilUnter100ms: 0.6 }),
    neu("E2", { language: "en" }, { anteilUnter100ms: 0.9 }),
    neu("D1", { language: "de" }, { anteilUnter100ms: 0.3 }),
    zeile("Alt", { anteilUnter100ms: 0.2 }),
  ]);

  it("splits the primary metric by the language of the row", () => {
    const ergebnis = vergleicheLaeufe(basis, arm, zeitArm);
    expect(ergebnis.sprachen).toEqual([
      { sprache: "en", songs: 2, basis: expect.closeTo(0.6, 9), arm: expect.closeTo(0.75, 9), differenzPunkte: expect.closeTo(15, 6) },
      { sprache: "(unbekannt)", songs: 1, basis: 0.2, arm: 0.2, differenzPunkte: 0 },
      { sprache: "de", songs: 1, basis: 0.4, arm: 0.3, differenzPunkte: expect.closeTo(-10, 6) },
    ]);
    const text = formatiereBericht(ergebnis, basis, arm, zeitArm);
    expect(text).toContain("| Sprache | n | m.anteilUnter100ms Basis | Arm | Differenz |");
    expect(text).toContain("| en | 2 | 60.0% | 75.0% | +15.0 |");
    expect(text).toContain("| de | 1 | 40.0% | 30.0% | -10.0 |");
  });

  it("the language shares add up to the overall mean", () => {
    const ergebnis = vergleicheLaeufe(basis, arm, zeitArm);
    const gewichtet =
      ergebnis.sprachen.reduce((s, x) => s + x.differenzPunkte * x.songs, 0) / ergebnis.songs;
    expect(gewichtet).toBeCloseTo(ergebnis.mittelPunkte, 6);
  });

  it("always reports the same means for both runs, over the songs that have them", () => {
    const b = lauf([
      neu("A", { singbar: singbar(0.5, 0.8, 0.6), anteilOhneTonhoehe: 0.2 }, { p90AbweichungMs: 300 }),
      neu("B", { singbar: singbar(0.7, 0.9, 0.8), anteilOhneTonhoehe: 0.0 }, { p90AbweichungMs: 100 }),
      zeile("Alt", { p90AbweichungMs: 500 }),
    ]);
    const a = lauf([
      neu("A", { singbar: singbar(0.6, 0.8, 0.7), anteilOhneTonhoehe: 0.1 }, { p90AbweichungMs: 200 }),
      neu("B", { singbar: singbar(0.8, 0.9, 0.9), anteilOhneTonhoehe: 0.1 }, { p90AbweichungMs: 100 }),
      zeile("Alt", { p90AbweichungMs: 300 }),
    ]);
    const ergebnis = vergleicheLaeufe(b, a, zeitArm);
    // Rendered before the assertions below: bun's toMatchObject writes its
    // asymmetric matchers into the object it checks.
    const text = formatiereBericht(ergebnis, b, a, zeitArm);
    const wert = (metrik: string) => ergebnis.mittelwerte.find((w) => w.metrik === metrik);
    expect(ergebnis.mittelwerte.map((w) => w.metrik)).toEqual([
      "m.anteilUnter50ms",
      "m.anteilUnter100ms",
      "m.p90AbweichungMs",
      "m.anteilGepaart",
      "m.anteilPitchExakt",
      "singbar.singbarGesamt",
      "singbar.treffer",
      "singbar.wertbarAnteil",
      "singbarReferenz.singbarGesamt",
      "anteilOhneTonhoehe",
    ]);
    expect(wert("m.p90AbweichungMs")).toEqual({ metrik: "m.p90AbweichungMs", songs: 3, basis: 300, arm: 200 });
    expect(wert("singbar.singbarGesamt")).toMatchObject({ songs: 2, basis: expect.closeTo(0.6, 9), arm: expect.closeTo(0.7, 9) });
    expect(wert("singbar.wertbarAnteil")).toMatchObject({ songs: 2, basis: expect.closeTo(0.7, 9), arm: expect.closeTo(0.8, 9) });
    expect(wert("anteilOhneTonhoehe")).toMatchObject({ songs: 2, basis: expect.closeTo(0.1, 9), arm: expect.closeTo(0.1, 9) });

    expect(text).toContain("| m.p90AbweichungMs | 3 | 300 ms | 200 ms |");
    expect(text).toContain("| singbar.singbarGesamt | 2 | 60.0% | 70.0% |");
    expect(text).toContain("| singbarReferenz.singbarGesamt | 2 | 70.0% | 70.0% |");
    expect(text).toContain("| anteilOhneTonhoehe | 2 | 10.0% | 10.0% |");
  });

  it("old files: the singability lines show that nothing was measured", () => {
    const b = lauf([zeile("A")]);
    const a = lauf([zeile("A")]);
    const ergebnis = vergleicheLaeufe(b, a, optionen);
    const text = formatiereBericht(ergebnis, b, a, optionen);
    expect(text).toContain("| singbar.singbarGesamt | 0 | - | - |");
    expect(text).toContain("| m.anteilUnter50ms | 1 | 30.0% | 30.0% |");
    // The share of notes without pitch is only shown when a row has it.
    expect(text).not.toContain("anteilOhneTonhoehe");
  });

  it("the means leave out songs whose reference does not fit", () => {
    const b = lauf([neu("Gut", { singbar: singbar(0.6) }), neu("Schief", { singbar: singbar(0.0), referenz: verschoben(900) })]);
    const a = lauf([neu("Gut", { singbar: singbar(0.6) }), neu("Schief", { singbar: singbar(0.0) })]);
    const ergebnis = vergleicheLaeufe(b, a, zeitArm);
    expect(ergebnis.mittelwerte.find((w) => w.metrik === "singbar.singbarGesamt")).toMatchObject({ songs: 1, basis: 0.6 });
  });
});
