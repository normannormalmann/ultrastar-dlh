import { Download, Keyboard, RefreshCw, SlidersVertical } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type {
  MelodyManiaInstallResult,
  MelodyManiaModStatus,
} from "../../shared/ipcContract.ts";
import { thrownErrorText } from "../errorText.ts";
import { useT } from "../i18n/index.tsx";
import { installHint } from "../melodyManiaHint.ts";

/** Settings section that installs the live vocals hotkeys into Melody Mania. */
export const MelodyManiaSection = () => {
  const t = useT();
  const m = t.settings.melodyMania;
  const [status, setStatus] = useState<MelodyManiaModStatus | null>(null);
  const [installing, setInstalling] = useState(false);
  const [result, setResult] = useState<MelodyManiaInstallResult | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setStatus(await window.ultrastar.melodyManiaStatus());
    } catch (e) {
      setError(thrownErrorText(t, e));
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const install = async () => {
    setInstalling(true);
    setError("");
    setResult(null);
    try {
      setResult(await window.ultrastar.melodyManiaInstallMod());
      await load();
    } catch (e) {
      setError(thrownErrorText(t, e));
    } finally {
      setInstalling(false);
    }
  };

  const label = (s: MelodyManiaModStatus): string => {
    if (s.state === "gameMissing") return m.gameMissing;
    if (s.state === "notInstalled") return m.notInstalled;
    if (s.state === "outdated") return m.outdated;
    return s.enabled ? m.installedActive : m.installedNotEnabled;
  };

  return (
    <>
      <h3 style={{ marginTop: 28 }}>{m.title}</h3>
      <p className="muted">{m.intro}</p>
      {status === null ? (
        <p className="muted">{t.settings.checking}</p>
      ) : (
        <>
          <p>
            {t.settings.statusLabel} <strong>{label(status)}</strong>
          </p>
          {status.state !== "gameMissing" && (
            <div className="row">
              <button
                className={
                  status.state === "installed" && status.enabled
                    ? "btn"
                    : "btn primary"
                }
                type="button"
                disabled={installing}
                onClick={() => void install()}
              >
                {status.state === "notInstalled" ? (
                  <Download size={14} aria-hidden />
                ) : (
                  <RefreshCw size={14} aria-hidden />
                )}
                {installing
                  ? m.installing
                  : status.state === "notInstalled"
                    ? m.install
                    : status.state === "outdated"
                      ? m.update
                      : m.reinstall}
              </button>
            </div>
          )}
        </>
      )}
      {result && (
        <p className="muted" role="status">
          {
            {
              done: m.done,
              manual: m.doneManual,
              gameRunning: m.doneGameRunning,
            }[installHint(result)]
          }
        </p>
      )}
      <p className="muted" style={{ marginTop: 8 }}>
        <Keyboard size={14} aria-hidden style={{ verticalAlign: "-2px" }} />{" "}
        {m.keys}
      </p>
      <p className="muted" style={{ marginTop: 4 }}>
        <SlidersVertical size={14} aria-hidden style={{ verticalAlign: "-2px" }} />{" "}
        {m.midi}
      </p>
      {error && <div className="error-banner">{error}</div>}
    </>
  );
};
