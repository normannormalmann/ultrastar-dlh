// scripts/evaluate-pipeline.ts
// Qualitaetsnachweis: laesst die Pipeline gegen von Menschen gesyncte
// Referenzsongs laufen und meldet die Abweichung.
// Aufruf: bun run scripts/evaluate-pipeline.ts scripts/reference-corpus.json
//         [--out ergebnis.json --run <name>] [--eval-dir .pipeline-cache/eval]
//         [--offset 0] [--limit 10] [--kein-lrc-abruf]
// Nothing is written into a song folder. Work files live in the evaluation
// area: <eval-dir>/<run>/<songId>/ holds song_data.json and
// originalPitch.json of that run, <eval-dir>/_shared/<songId>/ what every
// run of a song shares (lyrics text, extracted audio, a fetched LRC).
// --run names the run and is required with --out.
// --offset/--limit schneiden einen Block aus dem Korpus. Ein Lauf ueber
// Stunden ueberlebt keinen erzwungenen Windows-Neustart; in Bloecken
// kostet eine Unterbrechung hoechstens den laufenden Song, weil jeder
// Block seine Ergebnisse selbst schreibt.
// --out schreibt die Rohwerte je Song. Aus zwei Markdown-Tabellen laesst
// sich kein GEPAARTER Vergleich rechnen, und ungepaart verschenkt man bei
// dieser Streuung den Grossteil der Aussagekraft.
// Interpreter ueber PIPELINE_PYTHON steuern (z.B. die venv aus
// python-sidecar/.venv), sonst wird 'python' aus dem PATH genutzt.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  access,
  copyFile,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { promisify } from "node:util";
import { basename, join, resolve } from "node:path";
import { Effect } from "effect";
import {
  compareToReference,
  DRIFT_GRENZE_MS_PRO_S,
  type Metrics,
  parseReferenceTxt,
} from "../src/core/create/evaluate.ts";
import { runPipeline } from "../src/core/create/pipeline.ts";
import {
  checkReferenceFit,
  parsePitchTrack,
  type PitchTrack,
  type ReferenceFit,
  type Singability,
  scoreSingability,
  timedNotes,
} from "../src/core/create/singability.ts";
import { renderSongTxt } from "../src/core/create/writeSongTxt.ts";
import { fetchSyncedLyrics } from "../src/core/create/lrclib.ts";

/** `language` overrides the manifest's for this song (a mixed corpus). */
type Eintrag = {
  artist: string;
  title: string;
  songDir: string;
  language?: string;
};

/** Ein Lauf, so wie er in die JSON-Ausgabe geht. */
type Zeile = {
  name: string;
  songDir: string;
  lrc: boolean;
  sekunden: number;
  m: Metrics;
  interpolationsAnteil: number;
  /** Folder of this song in the evaluation area. */
  songId: string;
  /** The language the pipeline ran with (per song, else the manifest's). */
  language: string;
  /** Share of our notes the pipeline could measure no pitch for. */
  anteilOhneTonhoehe: number;
  /**
   * Singability of OUR notes and of the REFERENCE's notes, both against
   * this run's originalPitch.json, and whether the reference sits on the
   * voice at all. Missing when the pitch track could not be read.
   */
  singbar?: Singability;
  singbarReferenz?: Singability;
  referenz?: ReferenceFit;
};

/** Ein Song, der gar nicht erst ausgewertet werden konnte. */
type Fehlzeile = { name: string; songDir: string; fehler: string };

/**
 * Anteil der Noten, deren Zeiten interpoliert statt gemessen sind.
 * verarbeitung.py setzt confidence 0 fuer genau diese Abschnitte. Der
 * beste verfuegbare Mediator: hebt ein besserer Stem die Zeitmetriken,
 * dann fast sicher ueber mehr Anker und weniger Interpolation. Bewegt
 * sich dieser Wert nicht, waehrend die Zeiten sich bewegen, stimmt etwas
 * mit der Messung nicht.
 */
const interpolationsAnteil = (daten: {
  notes: unknown[];
  sections: { fromNoteIndex: number; toNoteIndex: number; confidence: number }[];
}): number => {
  if (daten.notes.length === 0) return 0;
  const interpoliert = daten.sections
    .filter((a) => a.confidence === 0)
    .reduce((summe, a) => summe + (a.toNoteIndex - a.fromNoteIndex), 0);
  return interpoliert / daten.notes.length;
};

/** Default evaluation area, relative to the working directory. */
export const EVAL_WURZEL = join(".pipeline-cache", "eval");
/** Holds what all runs of a song share; no run may carry this name. */
export const GETEILT = "_shared";

/** A run name becomes a folder name: plain characters, so never "_shared". */
export const gueltigerLaufName = (name: string): boolean =>
  /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name);

/**
 * Stable, filesystem-safe id of a song folder: a readable slug of the
 * folder name plus a short hash of the whole path, so two folders of the
 * same name in different places do not collide. The path is normalised
 * (absolute, forward slashes, no trailing slash, lower case on Windows
 * where the file system ignores case) so that the same folder always
 * gives the same id.
 */
export const songId = (
  songDir: string,
  platform: NodeJS.Platform = process.platform,
): string => {
  let pfad = resolve(songDir).replace(/\\/g, "/").replace(/\/+$/, "");
  if (platform === "win32") pfad = pfad.toLowerCase();
  const hash = createHash("sha256").update(pfad).digest("hex").slice(0, 10);
  const slug = basename(pfad)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return `${slug || "song"}-${hash}`;
};

/** Where one song's files of one run and its shared files live. */
export const evalPfade = (
  evalWurzel: string,
  lauf: string,
  songDir: string,
): {
  laufDir: string;
  geteiltDir: string;
  songData: string;
  lyrics: string;
  audio: string;
  lrc: string;
} => {
  const id = songId(songDir);
  const laufDir = join(evalWurzel, lauf, id);
  const geteiltDir = join(evalWurzel, GETEILT, id);
  return {
    laufDir,
    geteiltDir,
    songData: join(laufDir, "song_data.json"),
    lyrics: join(geteiltDir, "lyrics.txt"),
    audio: join(geteiltDir, "audio.wav"),
    lrc: join(geteiltDir, LRC_DATEI),
  };
};

/** The stems the pipeline publishes next to its output; too large to keep. */
export const STEM_DATEIEN = ["vocals.wav", "instrumental.wav"];
const PITCH_DATEI = "originalPitch.json";

// lrclib.ts liefert nur noch Text -- die Erstellen-UI hat zur Abfragezeit
// kein Songverzeichnis, und die Pipeline will einen Pfad, also cached dieses
// Skript selbst. Frueher lag die Datei im Songordner; dort wird sie weiter
// GELESEN (fruehere Laeufe haben sie hinterlassen, und ein Lauf soll
// dieselben Anker sehen wie sein Vorgaenger), geschrieben wird nur noch in
// den geteilten Bereich.
const LRC_DATEI = "synced-lyrics.lrc";

const vorhanden = (pfad: string): Promise<boolean> =>
  access(pfad).then(
    () => true,
    () => false,
  );

/** The LRC to use: the one in the song folder first, then the shared one. */
export const gecachteLrc = async (
  songDir: string,
  geteilt: string,
): Promise<string | null> => {
  for (const pfad of [join(songDir, LRC_DATEI), geteilt]) {
    if (await vorhanden(pfad)) return pfad;
  }
  return null;
};

/**
 * Fetches the synced lyrics and keeps them in the shared area - never in
 * the song folder. Returns the file's path, or null when there are none.
 */
export const besorgeLrc = async (
  anfrage: { artist: string; title: string; durationSec: number },
  ziel: string,
  hole: (a: {
    artist: string;
    title: string;
    durationSec: number;
  }) => Promise<string | null> = fetchSyncedLyrics,
): Promise<string | null> => {
  const text = await hole(anfrage);
  if (!text) return null;
  await writeFile(ziel, text, "utf8");
  return ziel;
};

// Rueckfall, falls der #MP3-Header fehlt.
const AUDIO_KANDIDATEN = ["song.ogg", "song.mp3", "video.mp4", "audio.ogg", "audio.mp3"];

/**
 * Audio ueber den #MP3-Header des Referenz-.txt auflösen. Die Bibliothek
 * legt die Tonspur ueberwiegend als video.mp4 ab, nicht als song.ogg —
 * geratene Dateinamen finden dort nichts.
 */
export const findeAudio = async (dir: string, referenzTxt: string): Promise<string | null> => {
  const ausHeader = /^#MP3:(.*)$/m.exec(referenzTxt)?.[1]?.trim();
  if (ausHeader) {
    try {
      await access(join(dir, ausHeader));
      return join(dir, ausHeader);
    } catch {
      // Header zeigt ins Leere, Kandidaten versuchen
    }
  }
  for (const name of AUDIO_KANDIDATEN) {
    try {
      await access(join(dir, name));
      return join(dir, name);
    } catch {
      // weiter suchen
    }
  }
  return null;
};

/**
 * Baut aus dem Referenz-.txt die Lyrics-Zeilen zurueck: Silben eines
 * Abschnitts zusammensetzen, an "- " umbrechen. Damit stimmt die
 * Silbenfolge 1:1 mit der Referenz und der Vergleich ist wohldefiniert.
 */
export const lyricsAusReferenz = (referenzTxt: string): string[] => {
  // Jede Zeile traegt den Beat ihrer ersten Silbe: bei Duetten stehen die
  // Stimmen als Bloecke in der Datei (P1, dann P2), parseReferenceTxt
  // vergleicht aber in Zeitreihenfolge. Die Pipeline muss dieselbe Folge
  // sehen, sonst richtet sie Text in einer Reihenfolge aus, in der er nie
  // gesungen wird, und der Vergleich misst Alignment-Fehler, die keine sind.
  const zeilen: { beat: number; text: string }[] = [];
  let laufend = "";
  let beat = 0;
  let duett = false;
  const abschliessen = (): void => {
    if (laufend.trim()) zeilen.push({ beat, text: laufend.trim() });
    laufend = "";
  };
  for (const roh of referenzTxt.split("\n")) {
    // Nur das Windows-Zeilenende kappen, nicht trimEnd(): die letzte Silbe
    // eines Worts traegt hier ihr Leerzeichen als Trennzeichen zum naechsten
    // Wort. trimEnd() wuerde genau dieses Leerzeichen verschlucken und alle
    // Woerter einer Zeile zu einer Silbe verschmelzen (gemessen: 1,09 statt
    // 4,49 Woerter/Zeile ueber 60 Referenzsongs).
    const z = roh.replace(/\r$/, "");
    const note = /^[:*FR]\s+(-?\d+)\s+\d+\s+-?\d+\s?(.*)$/.exec(z);
    if (note) {
      if (!laufend) beat = Number.parseInt(note[1] ?? "0", 10);
      laufend += note[2] ?? "";
      continue;
    }
    if (/^P\s*\d/.test(z)) {
      // Stimmenwechsel ist immer auch ein Zeilenende.
      duett = true;
      abschliessen();
      continue;
    }
    if (z.startsWith("- ")) abschliessen();
  }
  abschliessen();
  if (duett) zeilen.sort((a, b) => a.beat - b.beat);
  return zeilen.map((z) => z.text);
};

const execFileAsync = promisify(execFile);

/** Container, aus denen erst eine Tonspur geloest werden muss. */
const CONTAINER = [".mp4", ".webm", ".mkv", ".avi", ".mov"];
/** Where earlier versions of this script kept the extracted audio. */
const ALTE_AUDIO_DATEI = ".eval-audio.wav";

/** Loest die Tonspur aus einem Container; `ziel` endet auf .wav. */
const extrahiereMitFfmpeg = async (quelle: string, ziel: string): Promise<void> => {
  // -vn: Bildspur weg. Mono/16 kHz waere verlockend, waere aber eine
  // stille Vorverarbeitung, die die Messung beeinflusst - der Sidecar
  // soll dasselbe Audio sehen wie im echten Lauf.
  await execFileAsync(
    "ffmpeg",
    ["-y", "-loglevel", "error", "-i", quelle, "-vn", ziel],
    { maxBuffer: 1024 * 1024 },
  );
};

/**
 * Der Sidecar liest die Tonspur ueber libsndfile, und das kennt kein mp4.
 * Heruntergeladene Songs bestehen aber genau daraus: song.txt, cover.jpg,
 * video.mp4 - eine separate Audiodatei gibt es nicht. Ohne diesen Schritt
 * ist der Harness gegen eine echte Bibliothek nicht lauffaehig.
 *
 * ffmpeg kommt aus dem PATH; die App bringt es ohnehin mit. Das Ergebnis
 * liegt im geteilten Bereich (`ziel`), nie im Songordner, damit ein zweiter
 * Lauf es wiederverwendet. Die Stufen der Pipeline cachen ueber den
 * INHALT der Audiodatei: dieselben Bytes an neuem Ort treffen den Cache.
 * Deshalb wird eine `.eval-audio.wav`, die ein frueherer Lauf im Songordner
 * hinterlassen hat, kopiert statt neu extrahiert - das sind garantiert die
 * Bytes, mit denen die frueheren Laeufe gerechnet haben.
 *
 * Erst unter vorlaeufigem Namen schreiben, dann umbenennen: eine durch
 * einen Abbruch halb geschriebene Datei wuerde sonst fuer immer als
 * fertige Tonspur gelten.
 */
export const stelleAudioBereit = async (
  songDir: string,
  referenzTxt: string,
  ziel: string,
  extrahiere: (quelle: string, ziel: string) => Promise<void> = extrahiereMitFfmpeg,
): Promise<string | null> => {
  const gefunden = await findeAudio(songDir, referenzTxt);
  if (!gefunden) return null;
  const istContainer = CONTAINER.some((e) => gefunden.toLowerCase().endsWith(e));
  if (!istContainer) return gefunden;
  if (await vorhanden(ziel)) return ziel;

  const vorlaeufig = ziel.replace(/\.wav$/, ".partial.wav");
  try {
    const alt = join(songDir, ALTE_AUDIO_DATEI);
    if (await vorhanden(alt)) await copyFile(alt, vorlaeufig);
    else await extrahiere(gefunden, vorlaeufig);
    await rename(vorlaeufig, ziel);
    return ziel;
  } catch (e) {
    await rm(vorlaeufig, { force: true }).catch(() => {});
    console.error(
      `${songDir}: ffmpeg konnte keine Tonspur loesen: ${
        e instanceof Error ? e.message : String(e)
      }`,
    );
    return null;
  }
};

/** The pitch track the pipeline published next to its output, if readable. */
const liesPitchSpur = async (laufDir: string): Promise<PitchTrack | null> => {
  try {
    return parsePitchTrack(
      JSON.parse(await readFile(join(laufDir, PITCH_DATEI), "utf8")),
    );
  } catch {
    return null;
  }
};

/** Value of `--name`; undefined when the flag is absent or has no value. */
const textArg = (name: string): string | undefined => {
  const i = process.argv.indexOf(`--${name}`);
  const wert = i >= 0 ? process.argv[i + 1] : undefined;
  return wert !== undefined && !wert.startsWith("--") ? wert : undefined;
};

const main = async (): Promise<void> => {
  const manifestPfad = process.argv[2];
  if (!manifestPfad || manifestPfad.startsWith("--")) {
    console.error(
      "Aufruf: bun run scripts/evaluate-pipeline.ts <manifest.json>\n" +
        "        [--out <block.json> --run <name>] [--eval-dir .pipeline-cache/eval]\n" +
        "        [--offset 0] [--limit <songs>] [--kein-lrc-abruf]",
    );
    process.exit(2);
  }
  // Checked before any song runs: a run that cannot say where its files go
  // must not start, and a result file without a run would mix the files of
  // two runs in one folder.
  const outPfad = textArg("out");
  const laufName = textArg("run") ?? (outPfad ? "" : "adhoc");
  if (!gueltigerLaufName(laufName)) {
    console.error(
      outPfad && !textArg("run")
        ? "--out braucht --run <name>: der Lauf bekommt einen eigenen Ordner im Auswertungsbereich."
        : `Ungueltiger Laufname: ${laufName} (Buchstaben, Ziffern, - und _)`,
    );
    process.exit(2);
  }
  const evalWurzel = textArg("eval-dir") ?? EVAL_WURZEL;
  // Offline runs and tests: use an LRC that is already there, fetch none.
  const lrcAbruf = !process.argv.includes("--kein-lrc-abruf");

  const manifest = JSON.parse(await readFile(manifestPfad, "utf8")) as {
    language?: string;
    songs: Eintrag[];
  };
  const sprache = manifest.language ?? "de";

  const zahlArg = (name: string, standard: number): number => {
    const i = process.argv.indexOf(`--${name}`);
    if (i < 0) return standard;
    const wert = Number.parseInt(process.argv[i + 1] ?? "", 10);
    return Number.isFinite(wert) ? wert : standard;
  };
  const offset = zahlArg("offset", 0);
  const limit = zahlArg("limit", manifest.songs.length);
  const block = manifest.songs.slice(offset, offset + limit);
  if (block.length === 0) {
    console.error(`Leerer Block: offset ${offset}, limit ${limit}`);
    process.exit(2);
  }
  if (offset > 0 || limit < manifest.songs.length) {
    console.log(
      `Block: Songs ${offset + 1}-${offset + block.length} von ${manifest.songs.length}`,
    );
  }
  // Nachtrag B: Modellpakete gehoeren in eine venv, nicht ins globale
  // Environment. Der Interpreter kommt daher aus der Umgebung, nicht aus
  // einer Konstante — so zeigt der Aufruf ohne Codeaenderung auf die venv.
  const pythonBin = process.env.PIPELINE_PYTHON ?? "python";
  const ergebnisse: Zeile[] = [];
  // Aus meta.stageVersions, damit die Datei selbst sagt, womit sie
  // gemessen wurde - sonst ist ein Vergleichslauf hinterher nicht mehr
  // zuzuordnen.
  let stufen: Record<string, string> = {};
  // Fehlschlaege wurden bisher nur nach stderr geschrieben und fallen
  // gelassen. Ein Arm, der drei Songs zum Absturz bringt, sieht dadurch
  // BESSER aus - genau die schweren Songs fehlen dann im Aggregat.
  const fehlschlaege: Fehlzeile[] = [];

  for (const song of block) {
    const referenzTxt = await readFile(join(song.songDir, "song.txt"), "utf8");
    const referenz = parseReferenceTxt(referenzTxt);
    const pfade = evalPfade(evalWurzel, laufName, song.songDir);
    await mkdir(pfade.laufDir, { recursive: true });
    await mkdir(pfade.geteiltDir, { recursive: true });
    const audio = await stelleAudioBereit(song.songDir, referenzTxt, pfade.audio);
    if (!audio) {
      console.error(`${song.artist} - ${song.title}: kein Audio gefunden, uebersprungen`);
      fehlschlaege.push({
        name: `${song.artist} - ${song.title}`,
        songDir: song.songDir,
        fehler: "kein Audio gefunden",
      });
      continue;
    }

    const lyricsPfad = pfade.lyrics;
    const songSprache = song.language ?? sprache;
    await writeFile(lyricsPfad, `${lyricsAusReferenz(referenzTxt).join("\n")}\n`, "utf8");

    const lauf = (syncedLyricsPath?: string) =>
      Effect.runPromise(
        Effect.either(
          runPipeline({
            audioPath: audio,
            lyricsPath: lyricsPfad,
            language: songSprache,
            outPath: pfade.songData,
            device: "auto",
            pythonBin,
            ...(syncedLyricsPath ? { syncedLyricsPath } : {}),
            onProgress: (stage, p) =>
              process.stderr.write(`\r${song.title}: ${stage} ${Math.round(p * 100)}%    `),
          }),
        ),
      );

    // Cache zuerst: bei wiederholten Bewertungslaeufen liegt die .lrc
    // schon vor und es braucht nur einen Pipeline-Lauf.
    const begonnen = Date.now();
    let lrcPfad = await gecachteLrc(song.songDir, pfade.lrc);
    let ergebnis = await lauf(lrcPfad ?? undefined);
    process.stderr.write("\n");

    if (ergebnis._tag === "Right" && !lrcPfad) {
      // Die Dauer ist erst jetzt bekannt -- holen und bei Treffer neu
      // ausrichten (nur align rechnet neu, der Rest kommt aus dem Cache).
      if (lrcAbruf) {
        lrcPfad = await besorgeLrc(
          {
            artist: song.artist,
            title: song.title,
            durationSec: ergebnis.right.meta.durationSec,
          },
          pfade.lrc,
        );
      }
      if (lrcPfad) {
        ergebnis = await lauf(lrcPfad);
        process.stderr.write("\n");
      }
    }

    // The stems the pipeline published next to its output are ~100 MB per
    // song and nothing here reads them; the stage cache keeps its own copy.
    for (const stem of STEM_DATEIEN)
      await rm(join(pfade.laufDir, stem), { force: true });

    if (ergebnis._tag === "Left") {
      const text = `${ergebnis.left.kind} ${ergebnis.left.detail ?? ""}`.trim();
      console.error(`${song.title}: FEHLER ${text}`);
      fehlschlaege.push({
        name: `${song.artist} - ${song.title}`,
        songDir: song.songDir,
        fehler: text,
      });
      continue;
    }

    const unser = parseReferenceTxt(
      renderSongTxt(ergebnis.right, {
        artist: song.artist,
        title: song.title,
        mp3: "x.ogg",
      }),
    );
    stufen = ergebnis.right.meta.stageVersions;
    // Both sets of notes against the SAME pitch track, the one this run
    // measured: the reference's score says what a human chart reaches on
    // this audio, ours is read against it.
    const spur = await liesPitchSpur(pfade.laufDir);
    if (!spur)
      console.error(`${song.title}: ${PITCH_DATEI} nicht lesbar, ohne Singbarkeit`);
    const referenzNoten = timedNotes(referenz);
    const noten = ergebnis.right.notes;
    ergebnisse.push({
      name: `${song.artist} - ${song.title}`,
      songDir: song.songDir,
      lrc: lrcPfad !== null,
      sekunden: Math.round((Date.now() - begonnen) / 1000),
      m: compareToReference(unser, referenz),
      interpolationsAnteil: interpolationsAnteil(ergebnis.right),
      songId: songId(song.songDir),
      language: songSprache,
      anteilOhneTonhoehe:
        noten.length === 0
          ? 0
          : noten.filter((n) => n.pitchStatus === "missing").length / noten.length,
      ...(spur
        ? {
            singbar: scoreSingability(timedNotes(unser), spur),
            singbarReferenz: scoreSingability(referenzNoten, spur),
            referenz: checkReferenceFit(referenzNoten, spur),
          }
        : {}),
    });
  }

  if (ergebnisse.length === 0) {
    console.error("Kein Song ausgewertet.");
    process.exit(1);
  }

  console.log("");
  console.log(
    "| Song | LRC | Paare | Gepaart | Median ms | Versatz ms | p90 ms | <50ms | kal.<50 | kal.<100 | <100ms | Notendiff | Pitch-Offset | Pitch-Anteil | Singbar | Singbar Ref. |",
  );
  console.log("|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  const prozent = (s: Singability | undefined): string =>
    s ? `${(s.singbarGesamt * 100).toFixed(0)}%` : "-";
  for (const { name, m, lrc, singbar, singbarReferenz, referenz } of ergebnisse) {
    console.log(
      `| ${name} | ${lrc ? "ja" : "nein"} | ${m.paare} | ${(m.anteilGepaart * 100).toFixed(0)}% | ` +
        `${m.medianAbweichungMs.toFixed(0)} | ${m.medianVersatzMs.toFixed(0)} | ` +
        `${m.p90AbweichungMs.toFixed(0)} | ${(m.anteilUnter50ms * 100).toFixed(0)}% | ` +
        `${(m.anteilUnter50msKalibriert * 100).toFixed(0)}% | ` +
        `${(m.anteilUnter100msKalibriert * 100).toFixed(0)}% | ` +
        `${(m.anteilUnter100ms * 100).toFixed(0)}% | ${m.notenzahlDifferenz} | ` +
        `${m.medianPitchOffset.toFixed(1)} | ${(m.anteilPitchExakt * 100).toFixed(0)}% | ` +
        `${prozent(singbar)} | ${prozent(singbarReferenz)} |`,
    );
    if (referenz && !referenz.passt) {
      console.log(
        `  Hinweis: Referenz liegt ${referenz.besterVersatzMs} ms neben der Stimme ` +
          `(Abdeckung ${(referenz.abdeckung0 * 100).toFixed(0)}% -> ${(referenz.abdeckungBest * 100).toFixed(0)}%).`,
      );
    }
    // Driftprofil als eigene Zeile: die Tabellenzelle waere fuer zehn Werte
    // zu schmal, deshalb steht die Zahlenreihe direkt darunter.
    console.log(`  Driftprofil: ${m.driftProfil.map((w) => w.toFixed(0)).join(", ")}`);
    // |Versatz| > 2 s ist kein Alignment-Problem mehr, sondern ein Indiz,
    // dass die Referenz zu einer anderen Audio-Edition gehoert (im Pilot
    // hat genau dieser Fall einen ungueltigen Korpus-Song entlarvt).
    if (Math.abs(m.medianVersatzMs) > 2000) {
      console.log(
        "  Hinweis: |Versatz| > 2 s - Referenz passt vermutlich nicht zur Audio-Edition.",
      );
    }
    // Waechst der Versatz linear, laeuft das Audio in anderem Tempo als das
    // der Referenz (29.10.2026: +3,6 ms/s = +0,9 s uebers Lied, vom 2-s-Check
    // unbemerkt). Auch das ist eine Editionsfrage, kein Alignment-Problem.
    if (Math.abs(m.driftMsProSekunde) > DRIFT_GRENZE_MS_PRO_S) {
      console.log(
        `  Hinweis: Drift ${m.driftMsProSekunde.toFixed(1)} ms/s - Audio laeuft in anderem Tempo als die Referenz-Edition.`,
      );
    }
  }

  const mittel = (f: (m: Metrics) => number): number =>
    ergebnisse.reduce((s, z) => s + f(z.m), 0) / ergebnisse.length;

  const mitLrc = ergebnisse.filter((z) => z.lrc).length;

  console.log("");
  console.log(`Songs:               ${ergebnisse.length}`);
  console.log(`Songs mit LRC:       ${mitLrc}/${ergebnisse.length}`);
  console.log(`Anteil gepaart:      ${(mittel((m) => m.anteilGepaart) * 100).toFixed(0)}%`);
  console.log(`Median-Abweichung:   ${mittel((m) => m.medianAbweichungMs).toFixed(0)} ms`);
  console.log(`Median-Versatz:      ${mittel((m) => m.medianVersatzMs).toFixed(0)} ms`);
  console.log(`p90-Abweichung:      ${mittel((m) => m.p90AbweichungMs).toFixed(0)} ms`);
  console.log(`Anteil <50 ms:       ${(mittel((m) => m.anteilUnter50ms) * 100).toFixed(0)}%`);
  console.log(`Anteil <50 ms (kal.): ${(mittel((m) => m.anteilUnter50msKalibriert) * 100).toFixed(0)}%`);
  console.log(`Anteil <100 ms (kal.): ${(mittel((m) => m.anteilUnter100msKalibriert) * 100).toFixed(0)}%`);
  console.log(`Anteil <100 ms:      ${(mittel((m) => m.anteilUnter100ms) * 100).toFixed(0)}%`);
  console.log(`Median-Pitch-Offset: ${mittel((m) => m.medianPitchOffset).toFixed(1)} Halbtoene`);
  console.log(`Anteil Pitch exakt:  ${(mittel((m) => m.anteilPitchExakt) * 100).toFixed(0)}%`);
  const mitSingbar = ergebnisse.filter((z) => z.singbar && z.singbarReferenz);
  const singbarMittel = (f: (z: Zeile) => number): string =>
    mitSingbar.length === 0
      ? "-"
      : `${((mitSingbar.reduce((s2, z) => s2 + f(z), 0) / mitSingbar.length) * 100).toFixed(0)}%`;
  console.log(`Singbar gesamt:      ${singbarMittel((z) => z.singbar?.singbarGesamt ?? 0)}`);
  console.log(`Singbar (Referenz):  ${singbarMittel((z) => z.singbarReferenz?.singbarGesamt ?? 0)}`);
  console.log(
    `Referenz passt nicht: ${ergebnisse.filter((z) => z.referenz && !z.referenz.passt).length}/${ergebnisse.length}`,
  );
  console.log(
    `Interpolationsanteil: ${(
      (ergebnisse.reduce((s2, z) => s2 + z.interpolationsAnteil, 0) /
        ergebnisse.length) *
      100
    ).toFixed(0)}%`,
  );

  // Fehlschlaege gehoeren ins Ergebnis, nicht nur nach stderr: sonst sieht
  // ein Lauf, der die schweren Songs verliert, besser aus als einer, der sie
  // durchbringt.
  if (fehlschlaege.length > 0) {
    console.log("");
    console.log(`Nicht ausgewertet:   ${fehlschlaege.length}`);
    for (const f of fehlschlaege) console.log(`  ${f.name}: ${f.fehler}`);
  }

  if (outPfad) {
    await writeFile(
      outPfad,
      `${JSON.stringify(
        { modelle: stufen, songs: ergebnisse, fehlschlaege },
        null,
        2,
      )}
`,
      "utf8",
    );
    console.log("");
    console.log(`Rohwerte: ${outPfad}`);
  }
};

// Nur beim direkten Aufruf ausfuehren, nicht beim Import in Tests
// (lyricsAusReferenz ist fuer evaluate-pipeline.test.ts exportiert).
if (import.meta.main) {
  await main();
}
