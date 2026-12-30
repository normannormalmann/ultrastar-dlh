import type { FC } from "react";
import { useDeferredValue, useMemo, useState } from "react";
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import { LibraryTools } from "../components/LibraryTools.tsx";
import { UsdbUpdatesPanel } from "../components/UsdbUpdatesPanel.tsx";
import { useT } from "../i18n/index.tsx";
import { buildLibraryView, prepareEntries } from "./libraryView.ts";

/**
 * The library check on its own page, away from the song list. The text
 * filter only narrows the USDB update check; the file check always covers
 * the whole library. Stays mounted (App.tsx), so a running USDB check keeps
 * its panel state across tab switches.
 */
export const LibraryCheckView: FC<{
  entries: ResolvedEntry[];
  /** The tab is shown (it stays mounted while hidden). */
  visible: boolean;
}> = ({ entries, visible }) => {
  const t = useT();
  const [filter, setFilter] = useState("");
  const deferredFilter = useDeferredValue(filter);
  const collator = useMemo(() => new Intl.Collator(t.locale), [t.locale]);
  const prepared = useMemo(() => prepareEntries(entries), [entries]);
  const rows = useMemo(
    () =>
      buildLibraryView(
        prepared,
        {
          text: deferredFilter,
          language: "",
          genre: "",
          yearFrom: "",
          yearTo: "",
          sortBy: "artist",
          unknownLabel: t.downloaded.unknown,
        },
        collator,
      ).rows,
    [prepared, deferredFilter, collator, t.downloaded.unknown],
  );

  return (
    <div>
      <h2>{t.nav.library}</h2>
      <p className="muted">{t.library.intro}</p>
      <LibraryTools visible={visible} />
      <UsdbUpdatesPanel
        entries={rows}
        allEntries={entries}
        visible={visible}
        filtered={deferredFilter.trim() !== ""}
        filterInput={
          <input
            className="input"
            style={{ width: 320 }}
            placeholder={t.usdb.filterPlaceholder}
            aria-label={t.usdb.filterPlaceholder}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        }
      />
    </div>
  );
};

export default LibraryCheckView;
