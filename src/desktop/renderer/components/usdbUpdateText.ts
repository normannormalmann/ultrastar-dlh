// src/desktop/renderer/components/usdbUpdateText.ts
// The plain sentence of a listed USDB update: what USDB changed (and, for a
// song the user changed too, what each side changed), in words a singer
// understands. The stored facts stay technical; only "Details" shows them
// as they are (usdbUpdatesView.ts, factText).
import type { UsdbFact } from "../../../core/library/usdbClassify.ts";
import type { UsdbResultRow } from "../../shared/ipcContract.ts";
import type { Katalog } from "../i18n/index.tsx";

/** Items named in a sentence; the rest is counted ("and 2 more changes"). */
const MAX_ITEMS = 3;
/** A shift of the notes as a whole is felt from about here on. */
const MIN_SHIFT_MS = 5;
/** Notes moving this much more than the mean: not one shift but several places. */
const SHIFT_SPREAD_MS = 25;

type HeaderWords = { name: string; the: string };

const headerWords = (t: Katalog, key: string): HeaderWords =>
  (t.usdb.text.header as Record<string, HeaderWords | undefined>)[key] ??
  t.usdb.text.unknownHeader(key);

/** Seconds with one or two decimals, e.g. "0,25" or "1,5". */
const seconds = (t: Katalog, ms: number): string =>
  new Intl.NumberFormat(t.locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
  }).format(Math.abs(ms) / 1000);

type Counted = Extract<UsdbFact, { count: number }>;

/** The count of a counted fact; 0 if there is none. */
const countOf = (facts: readonly UsdbFact[], code: Counted["code"]): number => {
  for (const f of facts) if (f.code === code && "count" in f) return f.count;
  return 0;
};

/** How the singing moved: one shift, several places, or nothing to tell. */
const timingItems = (t: Katalog, facts: readonly UsdbFact[]): string[] => {
  const x = t.usdb.text;
  const items: string[] = [];
  const byShift = (ms: number) =>
    ms < 0 ? x.earlier(seconds(t, ms)) : x.later(seconds(t, ms));
  let onset: Extract<UsdbFact, { code: "onsetShift" }> | undefined;
  let gap: Extract<UsdbFact, { code: "gapShift" }> | undefined;
  for (const f of facts) {
    if (f.code === "onsetShift") onset = f;
    else if (f.code === "gapShift") gap = f;
  }
  if (onset) {
    const mean = Math.abs(onset.meanMs);
    if (mean >= MIN_SHIFT_MS && onset.maxMs - mean <= SHIFT_SPREAD_MS)
      items.push(byShift(onset.meanMs));
    else if (onset.maxMs > SHIFT_SPREAD_MS) items.push(x.timingSeveral);
  } else if (gap && gap.ms !== 0) items.push(byShift(gap.ms));
  const moved = countOf(facts, "notesMoved");
  if (moved > 0) items.push(x.timingAt(moved));
  else if (
    !onset &&
    !gap &&
    facts.some((f) => f.code === "timingHeader" && (f.key === "GAP" || f.key === "BPM"))
  )
    items.push(x.timingChanged);
  return items;
};

/** One header change; musical headers without their raw values. */
const headerItem = (t: Katalog, fact: UsdbFact): string | null => {
  const x = t.usdb.text;
  if (fact.code === "localHeaderRemoved")
    return x.headerRemoved(headerWords(t, fact.key).the);
  if (fact.code !== "metadata" && fact.code !== "timingHeader") return null;
  // GAP and BPM without a timeline are part of the timing item.
  if (fact.key === "GAP" || fact.key === "BPM") return null;
  const { the } = headerWords(t, fact.key);
  if (fact.to === undefined) return x.headerRemoved(the);
  if (fact.code === "timingHeader") return x.headerTouched(the);
  return fact.from === undefined
    ? x.headerAdded(the, fact.to)
    : x.headerChanged(the, fact.from, fact.to);
};

/** What changed, as verb phrases in the order that matters to a singer. */
const changeItems = (
  t: Katalog,
  facts: readonly UsdbFact[],
  withHeaders: boolean,
): string[] => {
  const x = t.usdb.text;
  const items = timingItems(t, facts);
  const count = (code: Counted["code"]) => countOf(facts, code);
  if (count("lengthChanged") > 0) items.push(x.lengths(count("lengthChanged")));
  if (count("syllableChanged") > 0) items.push(x.lyrics(count("syllableChanged")));
  if (count("pitchChanged") > 0) items.push(x.pitches(count("pitchChanged")));
  if (count("notesAdded") > 0) items.push(x.notesAdded(count("notesAdded")));
  if (count("notesRemoved") > 0) items.push(x.notesRemoved(count("notesRemoved")));
  for (const f of facts)
    if (f.code === "typeChanged")
      items.push(x.noteTypes(f.count, t.usdb.noteType[f.from], t.usdb.noteType[f.to]));
  if (count("breaksMoved") > 0) items.push(x.lineBreaks(count("breaksMoved")));
  if (withHeaders)
    for (const f of facts) {
      const item = headerItem(t, f);
      if (item) items.push(item);
    }
  for (const f of facts)
    if (f.code === "errorFixed") items.push(x.fixed(t.usdb.issue[f.issue]));
  return items;
};

/** "A, B, C and 2 more changes" in the catalog's language. */
const listOf = (t: Katalog, items: readonly string[]): string => {
  const named =
    items.length > MAX_ITEMS
      ? [...items.slice(0, MAX_ITEMS), t.usdb.text.more(items.length - MAX_ITEMS)]
      : [...items];
  return new Intl.ListFormat(t.locale, { type: "conjunction" }).format(named);
};

/** What taking the update over would also do, one sentence each. */
const consequences = (t: Katalog, facts: readonly UsdbFact[]): string[] => {
  const x = t.usdb.text;
  const out: string[] = [];
  if (facts.some((f) => f.code === "beatHeaderDropped")) out.push(x.medleyDropped);
  else if (facts.some((f) => f.code === "beatHeaderRounded")) out.push(x.medleyShifts);
  for (const f of facts)
    if (f.code === "errorAdded") out.push(x.errorAdded(t.usdb.issue[f.issue]));
  return out;
};

/** A song changed on both sides: each side, then the headers both changed. */
const ownEditsSentence = (t: Katalog, row: UsdbResultRow): string => {
  const x = t.usdb.text;
  const parts: string[] = [];
  if (row.sides) {
    const mine = changeItems(t, row.sides.local, false);
    const theirs = changeItems(t, row.sides.remote, false);
    if (mine.length > 0) parts.push(x.youDid(listOf(t, mine)));
    if (theirs.length > 0) parts.push(x.usdbDid(listOf(t, theirs)));
  }
  const conflicts = (row.facts ?? []).flatMap((f) =>
    f.code === "metadata"
      ? [x.conflict(headerWords(t, f.key).name, f.from ?? x.emptyValue, f.to ?? x.emptyValue)]
      : [],
  );
  // Without the sides (no baseline) only the headers are known for sure.
  if (parts.length === 0 && (!row.sides || conflicts.length === 0))
    parts.push(x.bothChanged);
  return [...parts, ...conflicts].join(" ");
};

/** The second line of a listed song. */
export const rowSentence = (t: Katalog, row: UsdbResultRow): string => {
  if (row.category === "localEdited") return ownEditsSentence(t, row);
  const facts = row.facts ?? [];
  const x = t.usdb.text;
  if (facts.some((f) => f.code === "localUnreadable")) return x.localUnreadable;
  const items = changeItems(t, facts, true);
  const parts = items.length > 0 ? [x.usdbDid(listOf(t, items))] : [];
  parts.push(...consequences(t, facts));
  return parts.length > 0 ? parts.join(" ") : x.changedSomehow;
};

/**
 * When an update to look at matters ("Bitte kurz ansehen" only): the reason
 * to take it over, by what it changes most.
 */
export const rowHint = (t: Katalog, row: UsdbResultRow): string | null => {
  if (row.category === "localEdited" || row.unambiguous === true) return null;
  const h = t.usdb.text.hint;
  const facts = row.facts ?? [];
  if (row.category === "content")
    return facts.some((f) => f.code === "syllableChanged") ? h.lyrics : h.notes;
  if (row.category === "timing") return h.timing;
  return h.metadata;
};
