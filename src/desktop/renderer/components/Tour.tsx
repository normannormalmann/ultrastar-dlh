import type { FC, KeyboardEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n/index.tsx";
import type { ViewId } from "./Sidebar.tsx";
import { placeBubble, resolveTarget, type TourStep } from "./tourSteps.ts";

/** Room between the highlighted element and the edge of the cut-out. */
const PAD = 6;

/** Keeps Tab and Shift+Tab inside a dialog's buttons. */
export const trapTab = (
  e: KeyboardEvent<HTMLElement>,
  container: HTMLElement | null,
): void => {
  if (e.key !== "Tab" || !container) return;
  const buttons = Array.from(container.querySelectorAll("button"));
  const first = buttons[0];
  const end = buttons.at(-1);
  if (!first || !end) return;
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === container)) {
    e.preventDefault();
    end.focus();
  } else if (!e.shiftKey && active === end) {
    e.preventDefault();
    first.focus();
  }
};

/**
 * Spotlight tour: dims the window except for the step's target, with a
 * bubble next to it. The tour drives the sidebar view itself; clicks on the
 * app are blocked while it runs. Escape or "Überspringen" ends it at once.
 */
export const Tour: FC<{
  steps: TourStep[];
  onView: (view: ViewId) => void;
  /** Called once, however the tour ends (finished or skipped). */
  onEnd: () => void;
}> = ({ steps, onView, onEnd }) => {
  const t = useT();
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const step = steps[index];
  const last = index === steps.length - 1;

  // Switch the view, then measure once the switched view has painted. A
  // target found off screen (a long page) is scrolled into view first.
  useEffect(() => {
    if (!step) return;
    if (step.view) onView(step.view);
    setRect(null);
    setPos(null);
    let frame = requestAnimationFrame(() => {
      document
        .querySelector(`[data-tour="${step.target}"]`)
        ?.scrollIntoView({ block: "nearest" });
      frame = requestAnimationFrame(() => setRect(resolveTarget(step, document)));
    });
    return () => cancelAnimationFrame(frame);
  }, [step, onView]);

  // Window size changes or the page scrolls: follow the target.
  useEffect(() => {
    if (!step) return;
    const remeasure = () => setRect(resolveTarget(step, document));
    window.addEventListener("resize", remeasure);
    window.addEventListener("scroll", remeasure, true);
    return () => {
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("scroll", remeasure, true);
    };
  }, [step]);

  // The bubble's height depends on its text, so it is placed after render.
  useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (!bubble) return;
    const padded = rect && {
      left: rect.left - PAD,
      top: rect.top - PAD,
      right: rect.right + PAD,
      bottom: rect.bottom + PAD,
      width: rect.width + 2 * PAD,
      height: rect.height + 2 * PAD,
    };
    setPos(
      placeBubble(
        padded,
        { width: bubble.offsetWidth, height: bubble.offsetHeight },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [rect, index, t]);

  useEffect(() => {
    bubbleRef.current?.focus();
  }, [index]);

  const next = useCallback(() => {
    if (last) onEnd();
    else setIndex((i) => i + 1);
  }, [last, onEnd]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onEnd();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onEnd]);

  if (!step) return null;
  const titleId = `tour-title-${index}`;
  return (
    <div className="tour-layer">
      {rect ? (
        <div
          className="tour-spot"
          style={{
            left: rect.left - PAD,
            top: rect.top - PAD,
            width: rect.width + 2 * PAD,
            height: rect.height + 2 * PAD,
          }}
        />
      ) : (
        <div className="tour-dim" />
      )}
      <div
        ref={bubbleRef}
        className="tour-bubble"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(e) => trapTab(e, bubbleRef.current)}
        style={
          pos
            ? { left: pos.left, top: pos.top }
            : { left: 0, top: 0, visibility: "hidden" }
        }
      >
        <div className="tour-count muted">
          {t.tour.step(index + 1, steps.length)}
        </div>
        <h3 id={titleId}>{step.title}</h3>
        <p>{step.text}</p>
        <div className="row">
          <button type="button" className="btn small" onClick={onEnd}>
            {t.tour.skip}
          </button>
          <span className="spacer" />
          {index > 0 && (
            <button
              type="button"
              className="btn small"
              onClick={() => setIndex((i) => i - 1)}
            >
              {t.tour.back}
            </button>
          )}
          <button type="button" className="btn small primary" onClick={next}>
            {last ? t.tour.done : t.tour.next}
          </button>
        </div>
      </div>
    </div>
  );
};

export default Tour;
