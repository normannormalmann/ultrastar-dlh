import { Mic, Sparkles } from "lucide-react";
import type { FC } from "react";
import { useEffect, useRef } from "react";
import type { WhatsNewVersion } from "../../shared/whatsNewVersions.ts";
import { useT } from "../i18n/index.tsx";
import { trapTab } from "./Tour.tsx";

export type StartModalScreen =
  | { kind: "welcome" }
  | { kind: "whatsNew"; version: WhatsNewVersion };

/**
 * The welcome for a fresh install, or what a release brought. Both offer a
 * tour; closing in any way (button, Escape) is reported through onClose.
 */
export const StartModal: FC<{
  screen: StartModalScreen;
  /** False when there is no tour to show: the tour button is left out. */
  canTour: boolean;
  onTour: () => void;
  onClose: () => void;
}> = ({ screen, canTour, onTour, onClose }) => {
  const t = useT();
  const primaryRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    primaryRef.current?.focus();
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    // Capture phase: ahead of any other Escape handler in the app.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const welcome = screen.kind === "welcome";
  return (
    <div
      className="modal-backdrop"
      // A click beside the dialog would move the focus to the body: keep it.
      onMouseDown={(e) => {
        if (!dialogRef.current?.contains(e.target as Node)) e.preventDefault();
      }}
    >
      <div
        ref={dialogRef}
        className="modal start-modal"
        role="dialog"
        onKeyDown={(e) => trapTab(e, dialogRef.current)}
        aria-modal="true"
        aria-labelledby="start-modal-title"
      >
        <h2 id="start-modal-title">
          {welcome ? (
            <Mic size={20} aria-hidden />
          ) : (
            <Sparkles size={20} aria-hidden />
          )}
          {welcome ? t.tour.welcomeTitle : t.whatsNew.title(screen.version)}
        </h2>
        {welcome ? (
          <p>{t.tour.welcomeText}</p>
        ) : (
          <ul>
            {t.whatsNew.versions[screen.version].points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        )}
        <div className="row">
          <span className="spacer" />
          <button
            ref={canTour ? undefined : primaryRef}
            type="button"
            className="btn"
            onClick={onClose}
          >
            {welcome ? t.tour.later : t.whatsNew.close}
          </button>
          {canTour && (
            <button
              ref={primaryRef}
              type="button"
              className="btn primary"
              onClick={onTour}
            >
              {welcome ? t.tour.start : t.whatsNew.showMe}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default StartModal;
