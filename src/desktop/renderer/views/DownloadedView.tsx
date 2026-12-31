import {
  BadgeCheck,
  FolderOpen,
  FolderSearch,
  Pencil,
  RefreshCw,
  Sparkles,
  Tags,
} from "lucide-react";
import type { FC } from "react";
import {
  memo,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ResolvedEntry } from "../../../core/library/migrateEntries.ts";
import type {
  ArchiveImportResult,
  GenreEnrichResult,
} from "../../shared/ipcContract.ts";
import CoverThumb from "../components/CoverThumb.tsx";
import {
  EnrichProgress,
  ScanProgress,
  useLibraryLoading,
} from "../components/LibraryProgress.tsx";
import UsdbQualityRefresh from "../components/UsdbQualityRefresh.tsx";
import { thrownErrorText } from "../errorText.ts";
import { useOpenEditor } from "../components/editor/openEditor.ts";
import { type Katalog, useT } from "../i18n/index.tsx";
import {
  buildLibraryView,
  prepareEntries,
  type SortKey,
} from "./libraryView.ts";

const PAGE_SIZE = 500;
/** The choices of the minimum-rating filter, in stars. */
const MIN_RATINGS = [3, 4, 4.5] as const;

const importMessage = (t: Katalog, r: ArchiveImportResult): string => {
  const parts = [t.downloaded.imported(r.imported)];
  if (r.importedWithoutVideo > 0) {
    parts.push(t.downloaded.importedWithoutVideo(r.importedWithoutVideo));
  }
  if (r.skipped > 0) parts.push(t.downloaded.importSkipped(r.skipped));
  if (r.refreshed > 0) {
    parts.push(t.downloaded.importRefreshed(r.refreshed));
  }
  return parts.join(" · ");
};

const SongRow = memo(({ entry: e }: { entry: ResolvedEntry }) => {
  const t = useT();
  const openEditor = useOpenEditor();
  // The folder cannot be reached: nothing to edit or open.
  const unavailable = e.offline || e.missing;
  return (
    <tr className={e.offline ? "is-offline" : undefined}>
      <td>
        <CoverThumb apiId={e.apiId} songDir={e.songDir} />
      </td>
      <td style={{ color: "var(--green)" }}>{e.artist}</td>
      <td>
        {e.title}
        {e.offline && <span className="offline-tag">{t.library.offline}</span>}
      </td>
      <td className="muted usdb-quality-cell">
        <span
          className="row-inline"
          style={{ gap: 6 }}
          title={
            e.views !== undefined
              ? t.downloaded.viewsTitle(e.views.toLocaleString(t.locale))
              : undefined
          }
        >
          {e.rating !== undefined && (
            <span className="usdb-rating">
              ★ {e.rating.toLocaleString(t.locale)}
            </span>
          )}
          {e.songcheck === true && (
            <span
              className="usdb-mark usdb-songcheck"
              role="img"
              aria-label={t.downloaded.songcheckMark}
              title={t.downloaded.songcheckMark}
              style={{ color: "var(--green)", display: "inline-flex" }}
            >
              <BadgeCheck size={14} aria-hidden />
            </span>
          )}
          {e.goldenNotes === true && (
            <span
              className="usdb-mark usdb-golden"
              role="img"
              aria-label={t.downloaded.goldenMark}
              title={t.downloaded.goldenMark}
              style={{ color: "var(--yellow)", display: "inline-flex" }}
            >
              <Sparkles size={14} aria-hidden />
            </span>
          )}
        </span>
      </td>
      <td className="muted">{e.downloadedAt.slice(0, 10)}</td>
      <td className="row" style={{ gap: 6 }}>
        <button
          className="btn small"
          type="button"
          title={t.editor.openTitle}
          disabled={unavailable}
          onClick={() =>
            openEditor({
              songDir: e.songDir,
              heading: `${e.artist} – ${e.title}`,
            })
          }
        >
          <Pencil size={14} aria-hidden />
          {t.editor.open}
        </button>
        <button
          className="btn small"
          type="button"
          disabled={unavailable}
          onClick={() => void window.ultrastar.openFolder(e.songDir)}
        >
          <FolderOpen size={14} aria-hidden />
          {t.downloaded.folder}
        </button>
      </td>
    </tr>
  );
});

export const DownloadedView: FC<{ entries: ResolvedEntry[] }> = ({
  entries,
}) => {
  const t = useT();
  const zahl = (n: number): string => n.toLocaleString(t.locale);
  // An empty list during a load is not an empty library.
  const loading = useLibraryLoading() && entries.length === 0;
  const [filter, setFilter] = useState("");
  const [langFilter, setLangFilter] = useState("");
  const [genreFilter, setGenreFilter] = useState("");
  const [yearFrom, setYearFrom] = useState("");
  const [yearTo, setYearTo] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("newest");
  const [songcheckOnly, setSongcheckOnly] = useState(false);
  const [goldenOnly, setGoldenOnly] = useState(false);
  const [minRating, setMinRating] = useState(0);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [importResult, setImportResult] = useState<ArchiveImportResult | null>(
    null,
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [enrichResult, setEnrichResult] = useState<GenreEnrichResult | null>(
    null,
  );

  // Render from the top again when filters/sorting change
  // biome-ignore lint/correctness/useExhaustiveDependencies: intentional reset on every criteria change
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    filter,
    langFilter,
    genreFilter,
    yearFrom,
    yearTo,
    sortBy,
    songcheckOnly,
    goldenOnly,
    minRating,
  ]);

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver((entries_) => {
      if (entries_.some((e) => e.isIntersecting)) {
        setVisibleCount((c) => c + PAGE_SIZE);
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  const runImport = async (): Promise<void> => {
    setImporting(true);
    setImportError(null);
    setImportResult(null);
    try {
      setImportResult(await window.ultrastar.archiveImport());
    } catch (e) {
      setImportError(thrownErrorText(t, e));
    } finally {
      setImporting(false);
    }
  };

  const runEnrich = async (): Promise<void> => {
    setEnriching(true);
    setEnrichResult(null);
    setImportError(null);
    try {
      setEnrichResult(await window.ultrastar.genresEnrich());
    } catch (e) {
      setImportError(thrownErrorText(t, e));
    } finally {
      setEnriching(false);
    }
  };

  const importButton = (
    <button
      className="btn"
      type="button"
      disabled={importing}
      onClick={() => void runImport()}
    >
      <FolderSearch size={14} aria-hidden />
      {importing ? t.downloaded.importing : t.downloaded.importArchive}
    </button>
  );

  // Typing stays responsive: the list follows a moment later.
  const deferredFilter = useDeferredValue(filter);
  const collator = useMemo(() => new Intl.Collator(t.locale), [t.locale]);
  const prepared = useMemo(() => prepareEntries(entries), [entries]);
  const { rows, facets } = useMemo(
    () =>
      buildLibraryView(
        prepared,
        {
          text: deferredFilter,
          language: langFilter,
          genre: genreFilter,
          yearFrom,
          yearTo,
          sortBy,
          songcheckOnly,
          goldenOnly,
          minRating,
          unknownLabel: t.downloaded.unknown,
        },
        collator,
      ),
    [
      prepared,
      deferredFilter,
      langFilter,
      genreFilter,
      yearFrom,
      yearTo,
      sortBy,
      songcheckOnly,
      goldenOnly,
      minRating,
      t.downloaded.unknown,
      collator,
    ],
  );
  const { languages: languageOptions, genres: genreOptions } = facets;
  // ISO timestamps order correctly as plain strings.
  const qualityAt = useMemo(
    () =>
      entries.reduce<string | null>(
        (latest, e) =>
          e.usdbQualityAt !== undefined &&
          (latest === null || e.usdbQualityAt > latest)
            ? e.usdbQualityAt
            : latest,
        null,
      ),
    [entries],
  );

  return (
    <div>
      <h2>{t.downloaded.heading(loading ? "…" : zahl(entries.length))}</h2>
      <div className="row" style={{ marginBottom: 14 }}>
        <input
          className="input"
          style={{ width: 320 }}
          placeholder={t.downloaded.filterPlaceholder}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <select
          className="input"
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
        >
          <option value="">{t.search.languageAll}</option>
          {langFilter && !languageOptions.some(([l]) => l === langFilter) && (
            <option value={langFilter}>{langFilter} (0)</option>
          )}
          {languageOptions.map(([lang, count]) => (
            <option key={lang} value={lang}>
              {lang} ({zahl(count)})
            </option>
          ))}
        </select>
        <select
          className="input"
          value={genreFilter}
          onChange={(e) => setGenreFilter(e.target.value)}
        >
          <option value="">{t.search.genreAll}</option>
          {genreFilter && !genreOptions.some(([g]) => g === genreFilter) && (
            <option value={genreFilter}>{genreFilter} (0)</option>
          )}
          {genreOptions.map(([g, count]) => (
            <option key={g} value={g}>
              {g} ({zahl(count)})
            </option>
          ))}
        </select>
        <input
          className="input"
          style={{ width: 90 }}
          type="number"
          placeholder={t.downloaded.yearFrom}
          value={yearFrom}
          onChange={(e) => setYearFrom(e.target.value)}
        />
        <input
          className="input"
          style={{ width: 90 }}
          type="number"
          placeholder={t.downloaded.yearTo}
          value={yearTo}
          onChange={(e) => setYearTo(e.target.value)}
        />
        <select
          className="input"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
        >
          <option value="newest">{t.downloaded.sortNewest}</option>
          <option value="artist">{t.downloaded.sortArtist}</option>
          <option value="title">{t.downloaded.sortTitle}</option>
          <option value="year">{t.downloaded.sortYear}</option>
          <option value="rating">{t.downloaded.sortRating}</option>
          <option value="views">{t.downloaded.sortViews}</option>
        </select>
        {importButton}
        <button
          className="btn"
          type="button"
          disabled={refreshing}
          aria-label={t.downloaded.refreshLabel}
          title={t.downloaded.refreshTitle}
          onClick={() => {
            setRefreshing(true);
            void window.ultrastar
              .libraryRefresh()
              .finally(() => setRefreshing(false));
          }}
        >
          <RefreshCw size={14} aria-hidden />
          {refreshing ? t.downloaded.refreshing : t.downloaded.refresh}
        </button>
        <button
          className="btn"
          type="button"
          disabled={enriching}
          onClick={() => void runEnrich()}
        >
          <Tags size={14} aria-hidden />
          {enriching ? t.downloaded.enriching : t.downloaded.enrichGenres}
        </button>
      </div>
      <div className="row" style={{ marginBottom: 10 }}>
        <select
          className="input"
          aria-label={t.downloaded.ratingAny}
          value={minRating}
          onChange={(e) => setMinRating(Number(e.target.value))}
        >
          <option value={0}>{t.downloaded.ratingAny}</option>
          {MIN_RATINGS.map((stars) => (
            <option key={stars} value={stars}>
              {t.downloaded.ratingMin(stars.toLocaleString(t.locale))}
            </option>
          ))}
        </select>
        <label className="row-inline muted" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={songcheckOnly}
            onChange={(e) => setSongcheckOnly(e.target.checked)}
          />
          {t.search.onlySongcheck}
        </label>
        <label className="row-inline muted" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={goldenOnly}
            onChange={(e) => setGoldenOnly(e.target.checked)}
          />
          {t.search.onlyGolden}
        </label>
      </div>
      <UsdbQualityRefresh lastAt={qualityAt} />
      {(langFilter ||
        genreFilter ||
        yearFrom ||
        yearTo ||
        filter ||
        songcheckOnly ||
        goldenOnly ||
        minRating > 0) && (
        <p className="muted">{t.downloaded.hits(zahl(rows.length))}</p>
      )}
      {importError && <div className="error-banner">{importError}</div>}
      {importResult && (
        <p className="muted">{importMessage(t, importResult)}</p>
      )}
      <EnrichProgress />
      {enrichResult && (
        <p className="muted">
          {t.downloaded.enrichResult(
            enrichResult.enriched,
            enrichResult.notFound,
            enrichResult.txtPatched,
          )}
          {enrichResult.txtFailed > 0
            ? t.downloaded.enrichFilesFailed(enrichResult.txtFailed)
            : ""}
          {enrichResult.cancelled ? t.downloaded.enrichCancelled : ""}
        </p>
      )}
      <ScanProgress />

      {loading ? (
        <p className="muted">{t.library.loading}</p>
      ) : entries.length === 0 ? (
        <div style={{ marginTop: 8 }}>
          <p className="muted" style={{ maxWidth: 520 }}>
            {t.downloaded.empty}
          </p>
          {importButton}
        </div>
      ) : rows.length === 0 ? (
        <p className="muted">{t.downloaded.noFilterHits}</p>
      ) : (
        <>
          <table className="song-table">
            <thead>
              <tr>
                <th style={{ width: 36 }} />
                <th>{t.downloaded.colArtist}</th>
                <th>{t.downloaded.colTitle}</th>
                <th>{t.downloaded.colRating}</th>
                <th>{t.downloaded.colDate}</th>
                <th style={{ width: 210 }} />
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, visibleCount).map((e) => (
                <SongRow key={e.songDir} entry={e} />
              ))}
            </tbody>
          </table>
          {rows.length > visibleCount && (
            <p className="muted">
              {t.downloaded.showingOf(
                zahl(Math.min(visibleCount, rows.length)),
                zahl(rows.length),
              )}
            </p>
          )}
        </>
      )}
      <div ref={sentinelRef} />
    </div>
  );
};

export default DownloadedView;
