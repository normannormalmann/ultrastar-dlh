import { Loader2, Scissors, Square } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type {
  StemFinished,
  StemLastPlan,
} from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useIpcEvent } from "../hooks.ts";
import { useT } from "../i18n/index.tsx";

const BYTES_PER_GB = 1024 ** 3;

/** Library tools section that separates vocals and instrumental stems. */
export const StemTools = () => {
  const t = useT();
  const s = t.library.stems;
  const progress = useIpcEvent("event:stemsProgress", null);
  const scan = useIpcEvent("event:stemsPlanProgress", null);
  const [last, setLast] = useState<StemLastPlan | null>(null);
  const plan = last?.plan ?? null;
  const [planning, setPlanning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [result, setResult] = useState<StemFinished | null>(null);
  const [error, setError] = useState("");
  const running = starting || progress !== null;

  const loadPlan = useCallback(async () => {
    setPlanning(true);
    try {
      const summary = await window.ultrastar.stemsPlan();
      setLast({ plan: summary, at: new Date().toISOString() });
      setError("");
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setPlanning(false);
    }
  }, [t]);

  // Planning scans the whole library: opening the view only asks for the
  // summary main remembers. A plan made meanwhile is newer and stays.
  useEffect(() => {
    void window.ultrastar
      .stemsLastPlan()
      .then((remembered) => setLast((current) => current ?? remembered))
      .catch((e) => setError(thrownErrorText(t, e)));
  }, [t]);

  useEffect(
    () =>
      window.ultrastar.on("event:stemsFinished", (finished) => {
        setStarting(false);
        setResult(finished);
        // The run changed the disk; scanning again is up to the button.
        setLast(null);
      }),
    [],
  );

  // A reloaded library (main sends the full list) outdates the summary too.
  useEffect(
    () => window.ultrastar.on("event:downloadedChanged", () => setLast(null)),
    [],
  );

  const start = async () => {
    setError("");
    setResult(null);
    setStarting(true);
    try {
      await window.ultrastar.stemsStart();
    } catch (e) {
      setStarting(false);
      setError(thrownErrorText(t, e));
    }
  };

  // The run's reasons are typed, but the text comes over IPC: an unknown
  // code (own key only, never a prototype member) falls back to the code.
  const reasonText = (reason: string): string =>
    Object.hasOwn(s.reason, reason)
      ? s.reason[reason as keyof typeof s.reason]
      : s.reasonUnknown(reason);

  const gb = plan
    ? (plan.estimateBytes / BYTES_PER_GB).toLocaleString(t.locale, {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
    : "";
  // The run reports a 0..1 fraction per song.
  const percent = new Intl.NumberFormat(t.locale, {
    style: "percent",
    maximumFractionDigits: 0,
  });
  const count = (n: number) => n.toLocaleString(t.locale);
  // Listing has no total yet: the bar then runs without a value.
  const scanText = !scan
    ? ""
    : scan.phase === "listing"
      ? s.scanListing(count(scan.folders))
      : scan.phase === "reading"
        ? s.scanReading(count(scan.done), count(scan.total))
        : s.scanChecking(count(scan.done), count(scan.total));

  return (
    <section className="library-tools" aria-label={s.heading}>
      <h3>{s.heading}</h3>
      <p className="muted">{s.intro}</p>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={running || planning}
          onClick={() => void loadPlan()}
        >
          {planning ? <Loader2 size={14} /> : null}{" "}
          {planning ? s.planning : s.checkPlan}
        </button>
        {plan && plan.open > 0 && (
          <button
            type="button"
            className="btn"
            disabled={running}
            onClick={() => void start()}
          >
            <Scissors size={14} /> {s.start(plan.open)}
          </button>
        )}
        {running && (
          <button
            type="button"
            className="btn"
            onClick={() =>
              void window.ultrastar
                .stemsCancel()
                .catch((e) => setError(thrownErrorText(t, e)))
            }
          >
            <Square size={14} /> {s.cancel}
          </button>
        )}
      </div>
      {scan && (
        <div role="status">
          <p>{scanText}</p>
          {scan.phase === "listing" ? (
            <progress aria-label={scanText} />
          ) : (
            <progress aria-label={scanText} value={scan.done} max={Math.max(scan.total, 1)} />
          )}
        </div>
      )}
      {plan && !running && (
        <p>{plan.open > 0 ? s.plan(plan.open, plan.alreadyDone, gb) : s.nothingToDo}</p>
      )}
      {last && !running && (
        <p className="muted">
          {s.planAt(
            new Date(last.at).toLocaleString(t.locale, {
              dateStyle: "short",
              timeStyle: "short",
            }),
          )}
        </p>
      )}
      {plan && !running && plan.open > 0 && (
        <p className="muted">{s.scratchHint}</p>
      )}
      {running && progress && (
        <p role="status">
          {s.progress(
            progress.index + 1,
            progress.total,
            progress.artist,
            progress.title,
          )}{" "}
          ({percent.format(progress.percent)})
          <br />
          <progress
            aria-label={s.progress(progress.index + 1, progress.total, progress.artist, progress.title)}
            value={progress.index + progress.percent}
            max={Math.max(progress.total, 1)}
          />
        </p>
      )}
      {error && (
        <p role="alert" className="editor-error">
          {error}
        </p>
      )}
      {result && !running && (
        <>
          <p role="status">{s.result(result.done, result.failed.length)}</p>
          {result.failed.length > 0 && (
            <details open>
              <summary>{s.failedHeading}</summary>
              <ul>
                {result.failed.map((failure) => (
                  <li key={`${failure.file}|${failure.reason}`}>
                    {reasonText(failure.reason)}
                    <br />
                    <small>{failure.file}</small>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </section>
  );
};
