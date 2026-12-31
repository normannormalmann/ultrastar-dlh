// scripts/compare-runs.ts
// Gepaarter Vergleich zweier Messlaeufe von evaluate-pipeline.ts
// (Basis gegen Arm), mit vorab festgelegter Entscheidungsregel.
//
// Die Regel steht hier im Code und nicht im Kopf, damit sie nach dem Lauf
// nicht mehr verschoben werden kann: Ausschlussliste, Primaermetrik,
// Schwelle, Bootstrap-Seed und die Gueltigkeitswaechter sind Eingaben,
// die Entscheidung ist Ausgabe.
//
// A metric is named by its path into a result row: "m.anteilUnter100ms",
// "singbar.singbarGesamt", "anteilOhneTonhoehe". A bare name of a timing
// metric ("anteilUnter100ms") still means "m.<name>".
import { DRIFT_GRENZE_MS_PRO_S, type Metrics } from "../src/core/create/evaluate.ts";
import type { ReferenceFit, Singability } from "../src/core/create/singability.ts";

/** Eine Zeile aus der --out-Datei von evaluate-pipeline.ts. */
export type Zeile = {
  name: string;
  songDir: string;
  lrc: boolean;
  sekunden: number;
  m: Metrics;
  interpolationsAnteil: number;
  // Everything below is missing in result files written before the
  // evaluation measured it.
  songId?: string;
  language?: string;
  anteilOhneTonhoehe?: number;
  singbar?: Singability;
  singbarReferenz?: Singability;
  referenz?: ReferenceFit;
};

/**
 * The value of a metric in a row, by its dotted path. A bare name is looked
 * up among the timing metrics first, then in the row itself. Undefined when
 * the row does not have it (an older result file) - never a silent 0.
 */
export const metrikWert = (zeile: Zeile, pfad: string): number | undefined => {
  const lies = (start: unknown, teile: string[]): unknown => {
    let wert: unknown = start;
    for (const teil of teile) {
      if (typeof wert !== "object" || wert === null) return undefined;
      wert = (wert as Record<string, unknown>)[teil];
    }
    return wert;
  };
  const teile = pfad.split(".");
  let wert = teile.length === 1 ? lies(zeile.m, teile) : undefined;
  if (wert === undefined) wert = lies(zeile, teile);
  if (typeof wert === "boolean") return Number(wert);
  return typeof wert === "number" && Number.isFinite(wert) ? wert : undefined;
};

/** Means both runs always report, whatever the primary metric is. */
export const BERICHT_METRIKEN = [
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
] as const;

/** A guard of the second kind: the arm's mean may fall by at most `punkte`. */
export type NichtSchlechter = { metrik: string; punkte: number };

/** "metric:points" as given on the command line. */
export const parseNichtSchlechter = (text: string): NichtSchlechter => {
  const trenner = text.lastIndexOf(":");
  const metrik = trenner > 0 ? text.slice(0, trenner) : "";
  const roh = trenner > 0 ? text.slice(trenner + 1) : "";
  const wert = Number(roh);
  if (!metrik || roh.trim() === "" || !Number.isFinite(wert) || wert < 0)
    throw new Error(`--nicht-schlechter erwartet <metrik>:<punkte>, bekam: ${text}`);
  return { metrik, punkte: wert };
};

/** Die --out-Datei eines Blocks. Mehrere Bloecke werden zu einem Lauf verkettet. */
export type Lauf = {
  modelle: Record<string, string>;
  songs: Zeile[];
  fehlschlaege: { name: string; songDir: string; fehler: string }[];
};

/** Metriken, die der Arm nicht veraendern darf. Weicht eine ab, ist ein
 * anderer Faktor als der untersuchte mitgewandert und der Lauf ungueltig. */
export const WAECHTER = [
  "anteilUnter50ms",
  "anteilUnter100ms",
  "anteilGepaart",
  "notenzahlDifferenz",
] as const satisfies readonly (keyof Metrics)[];

export type WaechterName = (typeof WAECHTER)[number] | "lrc";

export type Optionen = {
  ausschluss: string[];
  /** Dotted path into the row, or the bare name of a timing metric. */
  primaer: string;
  schwellePunkte: number;
  seed: number;
  ziehungen: number;
  /** Welche Waechter gelten. Standard: alle Zeitmetriken und das lrc-Flag
   * (passend fuer einen Arm, der nur die Tonhoehe tauscht). Ein Arm, der das
   * Alignment selbst veraendert, nennt hier nur Paarung und Notenzahl. */
  waechter?: readonly WaechterName[];
  /**
   * Metrics that may move but not fall: the arm's mean must not lie more
   * than `punkte` percentage points below the basis', else the arm is
   * rejected whatever the primary metric says. Meant for shares where more
   * is better.
   */
  nichtSchlechter?: readonly NichtSchlechter[];
  /** Keep songs whose reference does not fit its audio (default: leave out). */
  alleReferenzen?: boolean;
};

export type Differenz = { name: string; basis: number; arm: number; punkte: number };

export type WaechterVerletzung = {
  name: string;
  /** Eine der Zeitmetriken aus WAECHTER oder "lrc": ob fuer den Song ein
   * LRC als Anker vorlag (0/1). Weicht das ab, hat LRCLIB in einem der
   * Laeufe nicht geantwortet, und das Alignment ist ein anderes. */
  metrik: WaechterName;
  basis: number;
  arm: number;
};

export type Vergleich = {
  songs: number;
  differenzen: Differenz[];
  mittelPunkte: number;
  /** 95-%-Bootstrap-Konfidenzintervall des Mittels, in Punkten. */
  ki: [number, number];
  ausgeschlossen: string[];
  ungepaart: { basis: string[]; arm: string[] };
  waechterVerletzungen: WaechterVerletzung[];
  sekundaer: {
    sekundenJeSong: { basis: number; arm: number };
    pitchOffsetStreuung: { basis: number; arm: number };
  };
  /** Gepaarte Songs mit |medianVersatzMs| ueber der Editionsgrenze, die
   * nicht auf der Ausschlussliste stehen: wahrscheinlich eine andere
   * Edition als die Referenz, siehe ultrastar-basislinie. */
  editionsHinweise: { name: string; medianVersatzMs: number; driftMsProSekunde: number }[];
  /**
   * Songs left out because the BASIS run found their reference shifted
   * against the audio (ReferenceFit.passt false): every timing metric of
   * such a song measures the shift, not the pipeline.
   */
  referenzUnpassend: {
    name: string;
    besterVersatzMs: number;
    abdeckung0: number;
    abdeckungBest: number;
  }[];
  /** Compared songs whose basis row has no reference check (older file); they count as fitting. */
  ohneReferenzpruefung: number;
  /** Paired songs in which one run lacks the primary metric; not compared. */
  ohnePrimaer: string[];
  nichtSchlechter: {
    metrik: string;
    grenzePunkte: number;
    /** Paired songs that have the metric in both runs. */
    songs: number;
    basis: number;
    arm: number;
    differenzPunkte: number;
    verletzt: boolean;
  }[];
  /** The primary metric by language (the manifest's, carried in each row). */
  sprachen: {
    sprache: string;
    songs: number;
    basis: number;
    arm: number;
    differenzPunkte: number;
  }[];
  /** Means of BERICHT_METRIKEN over the paired songs that have the value in both runs. */
  mittelwerte: { metrik: string; songs: number; basis: number; arm: number }[];
  /** Why the decision is what it is, in words. */
  gruende: string[];
  entscheidung: "uebernehmen" | "verworfen" | "ungueltig";
};

/** Ab diesem Versatz zwischen Referenz und Audio gilt ein Song als andere Edition. */
export const EDITIONS_GRENZE_MS = 2000;

/** Anteil (0..1) in Prozentpunkte. */
const punkte = (anteil: number): number => anteil * 100;

const mittel = (werte: number[]): number =>
  werte.length === 0 ? 0 : werte.reduce((s, x) => s + x, 0) / werte.length;

/** Stichproben-Standardabweichung (n − 1). */
const streuung = (werte: number[]): number => {
  if (werte.length < 2) return 0;
  const m = mittel(werte);
  return Math.sqrt(werte.reduce((s, x) => s + (x - m) ** 2, 0) / (werte.length - 1));
};

/** mulberry32: klein, deterministisch, reicht fuer ein Bootstrap. Ein
 * fester Seed macht das KI reproduzierbar — die Entscheidung darf nicht
 * davon abhaengen, wie oft man das Skript laufen laesst. */
const zufall = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** Perzentil-Bootstrap des Mittels: Ziehen mit Zuruecklegen, 2,5 % und 97,5 %. */
export const bootstrapKi = (
  werte: number[],
  seed: number,
  ziehungen: number,
): [number, number] => {
  if (werte.length === 0) return [0, 0];
  const naechste = zufall(seed);
  const mittelwerte: number[] = [];
  for (let z = 0; z < ziehungen; z++) {
    let summe = 0;
    for (let i = 0; i < werte.length; i++) {
      summe += werte[Math.floor(naechste() * werte.length)] as number;
    }
    mittelwerte.push(summe / werte.length);
  }
  mittelwerte.sort((a, b) => a - b);
  const bei = (q: number): number =>
    mittelwerte[Math.min(mittelwerte.length - 1, Math.floor(q * mittelwerte.length))] as number;
  return [bei(0.025), bei(0.975)];
};

export const vergleicheLaeufe = (basis: Lauf, arm: Lauf, optionen: Optionen): Vergleich => {
  const raus = new Set(optionen.ausschluss);
  // The basis decides which references fit: one list for both runs, and
  // the arm cannot change which songs it is measured on.
  const referenzUnpassend: Vergleich["referenzUnpassend"] = optionen.alleReferenzen
    ? []
    : basis.songs
        .filter((z) => !raus.has(z.name) && z.referenz?.passt === false)
        .map((z) => ({
          name: z.name,
          besterVersatzMs: z.referenz?.besterVersatzMs ?? 0,
          abdeckung0: z.referenz?.abdeckung0 ?? 0,
          abdeckungBest: z.referenz?.abdeckungBest ?? 0,
        }));
  const unpassend = new Set(referenzUnpassend.map((r) => r.name));
  const drin = (z: Zeile): boolean => !raus.has(z.name) && !unpassend.has(z.name);
  const basisZeilen = new Map(basis.songs.filter(drin).map((z) => [z.name, z]));
  const armZeilen = new Map(arm.songs.filter(drin).map((z) => [z.name, z]));
  const ausgeschlossen = [...basis.songs, ...arm.songs]
    .map((z) => z.name)
    .filter((name, i, alle) => raus.has(name) && alle.indexOf(name) === i);

  // Paarung ueber den Namen, in der Reihenfolge der Basis: ein Block kann
  // im Arm in anderer Reihenfolge gelaufen sein.
  const gepaart = [...basisZeilen.keys()].filter((name) => armZeilen.has(name));
  const ungepaart = {
    basis: [...basisZeilen.keys()].filter((name) => !armZeilen.has(name)),
    arm: [...armZeilen.keys()].filter((name) => !basisZeilen.has(name)),
  };

  const differenzen: Differenz[] = [];
  const ohnePrimaer: string[] = [];
  const waechterVerletzungen: WaechterVerletzung[] = [];
  for (const name of gepaart) {
    const b = basisZeilen.get(name) as Zeile;
    const a = armZeilen.get(name) as Zeile;
    const basisWert = metrikWert(b, optionen.primaer);
    const armWert = metrikWert(a, optionen.primaer);
    if (basisWert === undefined || armWert === undefined) {
      // An older result file without this metric: no pair, and said so.
      ohnePrimaer.push(name);
    } else {
      differenzen.push({
        name,
        basis: basisWert,
        arm: armWert,
        punkte: punkte(armWert) - punkte(basisWert),
      });
    }
    const aktiv = optionen.waechter ?? [...WAECHTER, "lrc"];
    if (aktiv.includes("lrc") && b.lrc !== a.lrc) {
      waechterVerletzungen.push({ name, metrik: "lrc", basis: Number(b.lrc), arm: Number(a.lrc) });
    }
    for (const metrik of WAECHTER) {
      if (aktiv.includes(metrik) && b.m[metrik] !== a.m[metrik]) {
        waechterVerletzungen.push({ name, metrik, basis: b.m[metrik], arm: a.m[metrik] });
      }
    }
  }

  const mittelPunkte = mittel(differenzen.map((d) => d.punkte));
  const ki = bootstrapKi(
    differenzen.map((d) => d.punkte),
    optionen.seed,
    optionen.ziehungen,
  );

  const basisGepaart = gepaart.map((name) => basisZeilen.get(name) as Zeile);
  const armGepaart = gepaart.map((name) => armZeilen.get(name) as Zeile);

  /** Means of a metric over the paired songs that have it in both runs. */
  const gepaarteMittel = (
    metrik: string,
    namen: readonly string[] = gepaart,
  ): { songs: number; basis: number; arm: number } => {
    const b: number[] = [];
    const a: number[] = [];
    for (const name of namen) {
      const bw = metrikWert(basisZeilen.get(name) as Zeile, metrik);
      const aw = metrikWert(armZeilen.get(name) as Zeile, metrik);
      if (bw === undefined || aw === undefined) continue;
      b.push(bw);
      a.push(aw);
    }
    return { songs: b.length, basis: mittel(b), arm: mittel(a) };
  };

  const nichtSchlechter: Vergleich["nichtSchlechter"] = (optionen.nichtSchlechter ?? []).map(
    (regel) => {
      const werte = gepaarteMittel(regel.metrik);
      const differenzPunkte = punkte(werte.arm) - punkte(werte.basis);
      return {
        metrik: regel.metrik,
        grenzePunkte: regel.punkte,
        ...werte,
        differenzPunkte,
        // A hair of tolerance: 0.50 - 0.49 is not exactly one point in floats.
        verletzt: werte.songs > 0 && differenzPunkte < -regel.punkte - 1e-9,
      };
    },
  );

  // Die Reihenfolge ist Teil der Regel: ein ungueltiger Lauf bekommt kein
  // "verworfen" — das klaenge, als haette der Arm fair verloren. A guard
  // or a primary metric that no pair has cannot be checked, and a rule that
  // cannot be checked must not pass: also invalid.
  const gruende: string[] = [];
  let entscheidung: Vergleich["entscheidung"];
  const unpruefbar = nichtSchlechter.filter((n) => n.songs === 0);
  const gerissen = nichtSchlechter.filter((n) => n.verletzt);
  if (waechterVerletzungen.length > 0) {
    entscheidung = "ungueltig";
    gruende.push(`${waechterVerletzungen.length} Waechter-Verletzung(en): eine Metrik, die gleich bleiben muss, hat sich geaendert.`);
  } else if (gepaart.length > 0 && differenzen.length === 0) {
    entscheidung = "ungueltig";
    gruende.push(`Primaermetrik ${optionen.primaer} steht in keinem gepaarten Song (Tippfehler oder Ergebnisdateien ohne diese Messung).`);
  } else if (unpruefbar.length > 0) {
    entscheidung = "ungueltig";
    for (const n of unpruefbar)
      gruende.push(`Nicht-schlechter-Waechter ${n.metrik} steht in keinem gepaarten Song und ist nicht pruefbar.`);
  } else if (gerissen.length > 0) {
    entscheidung = "verworfen";
    for (const n of gerissen)
      gruende.push(
        `${n.metrik} faellt um ${Math.abs(n.differenzPunkte).toFixed(1)} Punkte (Basis ${punkte(n.basis).toFixed(1)}, Arm ${punkte(n.arm).toFixed(1)}), erlaubt sind hoechstens ${n.grenzePunkte}.`,
      );
  } else if (mittelPunkte >= optionen.schwellePunkte && ki[0] > 0) {
    entscheidung = "uebernehmen";
    gruende.push(`${optionen.primaer} steigt um ${mittelPunkte.toFixed(1)} Punkte (Schwelle ${optionen.schwellePunkte}), das KI schliesst die 0 aus.`);
  } else {
    entscheidung = "verworfen";
    gruende.push(
      mittelPunkte < optionen.schwellePunkte
        ? `${optionen.primaer} aendert sich um ${mittelPunkte.toFixed(1)} Punkte, die Schwelle ist ${optionen.schwellePunkte}.`
        : `${optionen.primaer} erreicht die Schwelle, aber das KI enthaelt die 0.`,
    );
  }

  const verglichen = differenzen.map((d) => d.name);
  const jeSprache = new Map<string, string[]>();
  for (const name of verglichen) {
    const sprache =
      (basisZeilen.get(name) as Zeile).language ??
      (armZeilen.get(name) as Zeile).language ??
      "(unbekannt)";
    jeSprache.set(sprache, [...(jeSprache.get(sprache) ?? []), name]);
  }
  const sprachen: Vergleich["sprachen"] = [...jeSprache]
    .map(([sprache, namen]) => {
      const werte = gepaarteMittel(optionen.primaer, namen);
      return { sprache, ...werte, differenzPunkte: punkte(werte.arm) - punkte(werte.basis) };
    })
    .sort((x, y) => y.songs - x.songs || x.sprache.localeCompare(y.sprache));

  const mittelwerte: Vergleich["mittelwerte"] = BERICHT_METRIKEN.map((metrik) => ({
    metrik,
    ...gepaarteMittel(metrik),
  }));
  const sekundaer: Vergleich["sekundaer"] = {
    sekundenJeSong: {
      basis: mittel(basisGepaart.map((z) => z.sekunden)),
      arm: mittel(armGepaart.map((z) => z.sekunden)),
    },
    pitchOffsetStreuung: {
      basis: streuung(basisGepaart.map((z) => z.m.medianPitchOffset)),
      arm: streuung(armGepaart.map((z) => z.m.medianPitchOffset)),
    },
  };

  const editionsHinweise = basisGepaart
    .filter(
      (z) =>
        Math.abs(z.m.medianVersatzMs) > EDITIONS_GRENZE_MS ||
        Math.abs(z.m.driftMsProSekunde) > DRIFT_GRENZE_MS_PRO_S,
    )
    .map((z) => ({
      name: z.name,
      medianVersatzMs: z.m.medianVersatzMs,
      driftMsProSekunde: z.m.driftMsProSekunde,
    }));

  return {
    songs: differenzen.length,
    differenzen,
    mittelPunkte,
    ki,
    ausgeschlossen,
    ungepaart,
    waechterVerletzungen,
    sekundaer,
    editionsHinweise,
    referenzUnpassend,
    ohneReferenzpruefung: basisGepaart.filter((z) => z.referenz === undefined).length,
    ohnePrimaer,
    nichtSchlechter,
    sprachen,
    mittelwerte,
    gruende,
    entscheidung,
  };
};

/** Bloecke (--offset/--limit-Laeufe) zu einem Lauf verketten. Doppelte
 * Songs oder abweichende Modelle sind Bedienfehler, keine Daten. */
export const verketteBloecke = (bloecke: Lauf[]): Lauf => {
  const erster = bloecke[0];
  if (!erster) throw new Error("kein Block angegeben");
  const gesehen = new Set<string>();
  const songs: Zeile[] = [];
  const fehlschlaege: Lauf["fehlschlaege"] = [];
  for (const block of bloecke) {
    for (const [stufe, modell] of Object.entries(block.modelle)) {
      if (erster.modelle[stufe] !== undefined && erster.modelle[stufe] !== modell) {
        throw new Error(
          `Bloecke mit verschiedenen Modellen: ${stufe} = ${erster.modelle[stufe]} und ${modell}`,
        );
      }
    }
    for (const z of block.songs) {
      if (gesehen.has(z.name)) throw new Error(`Song doppelt in den Bloecken: ${z.name}`);
      gesehen.add(z.name);
      songs.push(z);
    }
    fehlschlaege.push(...block.fehlschlaege);
  }
  return { modelle: { ...erster.modelle }, songs, fehlschlaege };
};

const vorzeichen = (x: number, stellen = 1): string =>
  `${x > 0 ? "+" : x < 0 ? "-" : ""}${Math.abs(x).toFixed(stellen)}`;

const modelleAlsText = (modelle: Record<string, string>): string =>
  Object.entries(modelle)
    .map(([k, v]) => `${k}=${v}`)
    .join(", ") || "(unbekannt)";

export const formatiereBericht = (
  v: Vergleich,
  basis: Lauf,
  arm: Lauf,
  optionen: Optionen,
): string => {
  const z: string[] = [];
  z.push(`Basis: ${modelleAlsText(basis.modelle)}`);
  z.push(`Arm:   ${modelleAlsText(arm.modelle)}`);
  z.push("");
  z.push(`Gepaarte Songs: ${v.songs}`);
  if (v.ausgeschlossen.length > 0) z.push(`Ausgeschlossen (${v.ausgeschlossen.length}): ${v.ausgeschlossen.join("; ")}`);
  if (v.ungepaart.basis.length > 0) z.push(`Nur in Basis: ${v.ungepaart.basis.join("; ")}`);
  if (v.ungepaart.arm.length > 0) z.push(`Nur im Arm:   ${v.ungepaart.arm.join("; ")}`);
  if (v.ohnePrimaer.length > 0)
    z.push(`Ohne ${optionen.primaer} in einem der Laeufe, nicht verglichen (${v.ohnePrimaer.length}): ${v.ohnePrimaer.join("; ")}`);
  if (v.referenzUnpassend.length > 0) {
    z.push(
      `Referenz passt nicht zum Audio, nicht verglichen (${v.referenzUnpassend.length}; --alle-referenzen nimmt sie mit):`,
    );
    for (const r of v.referenzUnpassend) {
      z.push(
        `  ${r.name}: Referenz ${Math.abs(r.besterVersatzMs)} ms zu ${r.besterVersatzMs > 0 ? "spaet" : "frueh"} ` +
          `(Versatz ${vorzeichen(r.besterVersatzMs, 0)} ms, Abdeckung ${punkte(r.abdeckung0).toFixed(0)}% -> ${punkte(r.abdeckungBest).toFixed(0)}%)`,
      );
    }
  } else if (optionen.alleReferenzen) {
    z.push("Referenzpruefung abgeschaltet (--alle-referenzen): auch verschobene Referenzen zaehlen mit.");
  }
  if (v.ohneReferenzpruefung > 0)
    z.push(`Ohne Referenzpruefung (aeltere Ergebnisdatei, gelten als passend): ${v.ohneReferenzpruefung}`);
  for (const lauf of [basis, arm]) {
    for (const f of lauf.fehlschlaege) z.push(`Fehlschlag (${lauf === basis ? "Basis" : "Arm"}): ${f.name}: ${f.fehler}`);
  }
  z.push("");
  z.push(`| Song | ${optionen.primaer} Basis | Arm | Differenz |`);
  z.push("|---|---|---|---|");
  for (const d of v.differenzen) {
    z.push(`| ${d.name} | ${punkte(d.basis).toFixed(0)}% | ${punkte(d.arm).toFixed(0)}% | ${vorzeichen(d.punkte)} |`);
  }
  z.push("");
  z.push(`Primaermetrik ${optionen.primaer}, gepaarte Differenz:`);
  z.push(`  Mittel ${vorzeichen(v.mittelPunkte)} Punkte, 95-%-KI [${vorzeichen(v.ki[0])}, ${vorzeichen(v.ki[1])}]`);
  z.push(`  (Bootstrap, ${optionen.ziehungen} Ziehungen, Seed ${optionen.seed}; Schwelle ${vorzeichen(optionen.schwellePunkte)})`);
  if (v.sprachen.length > 0) {
    z.push("");
    z.push(`| Sprache | n | ${optionen.primaer} Basis | Arm | Differenz |`);
    z.push("|---|---|---|---|---|");
    for (const s of v.sprachen) {
      z.push(
        `| ${s.sprache} | ${s.songs} | ${punkte(s.basis).toFixed(1)}% | ${punkte(s.arm).toFixed(1)}% | ${vorzeichen(s.differenzPunkte)} |`,
      );
    }
  }
  z.push("");
  z.push("| Mittel ueber die gepaarten Songs | n | Basis | Arm |");
  z.push("|---|---|---|---|");
  for (const w of v.mittelwerte) {
    // The share of notes without pitch exists in newer rows only; the
    // other lines stay, so a missing measurement is visible as such.
    if (w.songs === 0 && w.metrik === "anteilOhneTonhoehe") continue;
    const zahl = (x: number): string =>
      w.songs === 0 ? "-" : w.metrik.endsWith("Ms") ? `${x.toFixed(0)} ms` : `${punkte(x).toFixed(1)}%`;
    z.push(`| ${w.metrik} | ${w.songs} | ${zahl(w.basis)} | ${zahl(w.arm)} |`);
  }
  if (v.nichtSchlechter.length > 0) {
    z.push("");
    z.push("Nicht-schlechter-Waechter (Mittel des Arms darf hoechstens so weit unter der Basis liegen):");
    for (const n of v.nichtSchlechter) {
      z.push(
        n.songs === 0
          ? `  ${n.metrik}: in keinem gepaarten Song vorhanden - NICHT PRUEFBAR`
          : `  ${n.metrik}: Basis ${punkte(n.basis).toFixed(1)}%, Arm ${punkte(n.arm).toFixed(1)}%, ${vorzeichen(n.differenzPunkte)} Punkte ` +
              `(erlaubt -${n.grenzePunkte}, n=${n.songs}) - ${n.verletzt ? "VERLETZT" : "eingehalten"}`,
      );
    }
  }
  z.push("");
  z.push("Sekundaer:");
  z.push(`  Laufzeit je Song: Basis ${v.sekundaer.sekundenJeSong.basis.toFixed(0)} s, Arm ${v.sekundaer.sekundenJeSong.arm.toFixed(0)} s`);
  z.push(`  Streuung medianPitchOffset: Basis ${v.sekundaer.pitchOffsetStreuung.basis.toFixed(2)}, Arm ${v.sekundaer.pitchOffsetStreuung.arm.toFixed(2)} Halbtoene`);
  if (v.editionsHinweise.length > 0) {
    z.push("");
    z.push(
      `Hinweis: Versatz ueber ${EDITIONS_GRENZE_MS} ms oder Drift ueber ${DRIFT_GRENZE_MS_PRO_S} ms/s, aber nicht ausgeschlossen (andere Edition?):`,
    );
    for (const h of v.editionsHinweise) {
      z.push(
        `  ${h.name}: Versatz ${h.medianVersatzMs.toFixed(0)} ms, Drift ${h.driftMsProSekunde.toFixed(1)} ms/s`,
      );
    }
  }
  if (v.waechterVerletzungen.length > 0) {
    z.push("");
    z.push("Waechter verletzt (diese Metriken duerfen sich nicht aendern):");
    for (const w of v.waechterVerletzungen) z.push(`  ${w.name}: ${w.metrik} ${w.basis} -> ${w.arm}`);
  }
  z.push("");
  for (const grund of v.gruende) z.push(`Grund: ${grund}`);
  z.push(`ENTSCHEIDUNG: ${v.entscheidung.toUpperCase()}`);
  return `${z.join("\n")}\n`;
};

const liesListe = (argv: string[], flag: string): string[] => {
  const i = argv.indexOf(flag);
  if (i < 0) return [];
  const werte: string[] = [];
  for (let k = i + 1; k < argv.length && !(argv[k] as string).startsWith("--"); k++) {
    werte.push(argv[k] as string);
  }
  return werte;
};

const liesWert = (argv: string[], flag: string): string | undefined => liesListe(argv, flag)[0];

/** The values after EVERY occurrence of a repeatable flag. */
export const liesAlle = (argv: string[], flag: string): string[] => {
  const werte: string[] = [];
  argv.forEach((a, i) => {
    if (a !== flag) return;
    for (let k = i + 1; k < argv.length && !(argv[k] as string).startsWith("--"); k++) {
      werte.push(argv[k] as string);
    }
  });
  return werte;
};

const main = async (): Promise<void> => {
  const { readFile } = await import("node:fs/promises");
  const argv = process.argv.slice(2);
  const basisPfade = liesListe(argv, "--basis");
  const armPfade = liesListe(argv, "--arm");
  if (basisPfade.length === 0 || armPfade.length === 0) {
    console.error(
      "Aufruf: bun run scripts/compare-runs.ts --basis <block.json>... --arm <block.json>...\n" +
        "        [--ausschluss <liste.json>] [--primaer anteilPitchExakt] [--schwelle 5]\n" +
        "        [--seed 42] [--ziehungen 10000] [--waechter anteilGepaart,notenzahlDifferenz]\n" +
        "        [--nicht-schlechter <metrik>:<punkte>]... [--alle-referenzen]\n" +
        "Metriken als Pfad in die Ergebniszeile: m.anteilUnter100ms, singbar.singbarGesamt, ...\n" +
        "Die Ausschlussliste ist ein JSON-Array von Songnamen (\"Artist - Titel\").",
    );
    process.exit(2);
  }
  const lade = async (pfade: string[]): Promise<Lauf> =>
    verketteBloecke(
      await Promise.all(pfade.map(async (p) => JSON.parse(await readFile(p, "utf8")) as Lauf)),
    );
  const ausschlussPfad = liesWert(argv, "--ausschluss");
  const optionen: Optionen = {
    ausschluss: ausschlussPfad ? (JSON.parse(await readFile(ausschlussPfad, "utf8")) as string[]) : [],
    primaer: liesWert(argv, "--primaer") ?? "anteilPitchExakt",
    schwellePunkte: Number(liesWert(argv, "--schwelle") ?? 5),
    seed: Number(liesWert(argv, "--seed") ?? 42),
    ziehungen: Number(liesWert(argv, "--ziehungen") ?? 10000),
    waechter: liesWert(argv, "--waechter")?.split(",") as WaechterName[] | undefined,
    nichtSchlechter: liesAlle(argv, "--nicht-schlechter").map(parseNichtSchlechter),
    alleReferenzen: argv.includes("--alle-referenzen"),
  };
  const [basis, arm] = await Promise.all([lade(basisPfade), lade(armPfade)]);
  const ergebnis = vergleicheLaeufe(basis, arm, optionen);
  process.stdout.write(formatiereBericht(ergebnis, basis, arm, optionen));
  process.exit(ergebnis.entscheidung === "ungueltig" ? 1 : 0);
};

if (import.meta.main) {
  main().catch((fehler) => {
    console.error(fehler instanceof Error ? fehler.message : String(fehler));
    process.exit(1);
  });
}
