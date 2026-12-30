# USDB-Updates panel: sorted by what to do (design)

Approved by the user on 2026-12-29, before the 1.10.0 release.

## Why

In the visual check with a test library, the user found the panel incomprehensible. It is sorted by technical category ("Nur Raster", "Timing geändert", "Von dir bearbeitet"), and each row shows measurements ("GAP -250 ms · Einsätze verschoben: Ø -250 ms"). It is unclear whether anything needs doing, what a button does and what happens if nothing is pressed, so everything reads like an error.

## Goals

- At a glance: how many songs were checked, how many are current, how much (if anything) needs the user.
- Each song says in one plain sentence what USDB changed and whether it matters to the user.
- Two clear actions per song; one bulk action where it is safe.

## Non-goals and anti-goals

- No change to classification, merge, apply, journal, trash or undo logic. The safety rules stay exactly as they are.
- No technical term in the main view: Raster, GAP, BPM, Einsätze, Metadaten, Kategorie. Values stay available under "Details".
- Nothing may look like an error unless it is one.

## Approaches considered

1. **Group by what to do, with plain sentences (chosen).** Three action groups and a summary line; technical facts move to "Details".
2. Rewording the existing labels only: cheaper, but the technical grouping, and with it the confusion, stays.
3. A step-by-step assistant, one song at a time: too slow for many updates.

## Design

```
USDB-Updates                                   [Prüfen]
13 Songs geprüft · 8 aktuell · 5 mit Änderungen auf USDB

● Kann übernommen werden (1)                [Alle übernehmen]
  Queen – You're My Best Friend
  USDB hat das Erscheinungsjahr korrigiert: 1974 → 1975.

● Bitte kurz ansehen (2)
  WIER – Best Of Us
  USDB hat den Gesangseinsatz um 0,25 s vorverlegt.
  Nur nötig, wenn der Song bei dir nicht synchron läuft.
                                     [Übernehmen] [So lassen]
● Du hast den Song selbst geändert (2)
  Kate Nash – Paris Live Session
  Jahr: bei dir 2001, auf USDB 2010.
                          [USDB-Fassung nehmen] [Meine behalten]

▸ Konnte nicht geprüft werden (n)     (collapsed; only if n > 0)
▸ Zuletzt übernommen (1)              (collapsed; Rückgängig here)
```

### Groups

| Group | Contains (today's classification) |
|---|---|
| Kann übernommen werden | unambiguous results (metadata additions, clean error fixes, metadata changes the baseline proves to be USDB-only) |
| Bitte kurz ansehen | timing, content, and metadata changes that are not unambiguous because there is no baseline |
| Du hast den Song selbst geändert | localEdited and metadata conflicts (both sides changed the same header) |
| Konnte nicht geprüft werden | error rows (not found, request failed, unreadable), each with one plain reason sentence |
| Zuletzt übernommen | the applied log with undo, as today, collapsed by default |

- **Grid-only results never show.** During the check they are settled like "identical": only the baseline is written, which decision C already made safe. They count as current in the summary line, independent of the auto-apply setting.
- **Summary line:** "N Songs geprüft · A aktuell · B mit Änderungen auf USDB". While a check is running, a progress line replaces it.
- **Empty state:** "Alles aktuell. Keine deiner Songs wurde auf USDB geändert."

### Rows

- **Line 1:** artist – title.
- **Line 2:** one plain sentence built from the facts, in de/en/es:
  - Header changes name the header in words: Erscheinungsjahr, Genre, Sprache, Edition, Titel, Interpret, Cover, … and give old → new.
  - Timing says "Gesangseinsatz um X s vorverlegt/nach hinten verlegt" or "Timing an N Stellen angepasst".
  - Lyrics say "N Wörter im Text korrigiert", quoting the single word when there is one.
  - Notes say "N Töne geändert".
  - Several changes are joined into one sentence, or into a short list of at most 3 items with "und N weitere".
- **Hint line,** in "Bitte kurz ansehen" only: when the update matters. Timing: "Nur nötig, wenn der Song bei dir nicht synchron läuft." Lyrics: "Übernimm es, wenn du die Korrektur willst."
- **"Du hast den Song selbst geändert":** the sentence separates the sides, e.g. "Bei dir: 1 Ton geändert. Auf USDB: Gesangseinsatz 0,25 s früher." For a conflict on a header: "Jahr: bei dir 2001, auf USDB 2010."
- **Buttons:**
  - Übernehmen / So lassen; in the self-edited group USDB-Fassung nehmen / Meine behalten.
  - So lassen and Meine behalten are the existing keepLocal.
  - USDB-Fassung nehmen is the existing apply, after a short confirmation: "Deine eigenen Änderungen an diesem Song gehen dabei verloren (sie landen im Papierkorb)."
- **Details:** a toggle per row. It shows today's facts and the proposal view, and it holds the media-reload choice for timing rows: "Video und Ton auch neu laden", unchecked by default, with one explaining sentence.
- **Error texts:** a refused action (usdbMediaShared, fileLocked, …) shows a plain sentence in the row, not a code.

### Bulk and settings

- **"Alle übernehmen"** exists only on "Kann übernommen werden". It replaces today's notice with its two buttons, the filter chips and "Alle im Filter auswählen".
- **"Automatisch übernehmen"** moves to Settings. Wording: "Updates, die bedenkenlos übernommen werden können, automatisch übernehmen". Same stored setting, default off. When it is on, the panel shows one quiet line: "Wird automatisch übernommen" instead of the bulk button.
- **"Neu prüfen"** becomes a checkbox next to [Prüfen]: "Auch kürzlich geprüfte Songs". The scope search field stays.

### Docs

Update tutorial chapter 11 in de/en/es (same structure), and the README if it names the old categories. Regenerate panel screenshots if the docs use them (`bun run docs:screenshots`).

## Left to the builder

- Component split, the sentence builder's module (pure and tested, renderer side, next to `usdbUpdatesView.ts`) and the exact i18n keys.
- Icons from lucide-react, no emojis.
- Removing the now-unused i18n keys and view helpers.
