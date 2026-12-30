import type { FC, KeyboardEvent, MouseEvent } from "react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useT } from "../i18n/index.tsx";
import type { ViewId } from "./Sidebar.tsx";
import {
  placeBubble,
  resolveTarget,
  type TourStep,
  visibleShare,
} from "./tourSteps.ts";

const sameRect = (a: DOMRect | null, b: DOMRect | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.left === b.left &&
    a.top === b.top &&
    a.width === b.width &&
    a.height === b.height);

/** How long the layout has to be still before the target is scrolled back. */
const SCROLL_SETTLE_MS = 120;

/** Room between the highlighted element and the edge of the cut-out. */
const PAD = 6;

/**
 * mousedown handler for a backdrop and its dialog: anything but a control
 * (backdrop, text) must not take the focus away from the dialog's button.
 */
export const keepFocusUnlessControl = (e: MouseEvent<HTMLElement>): void => {
  if (!(e.target as Element).closest("button, a, input, select, textarea"))
    e.preventDefault();
};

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

  // Nothing to show (an entry without a mini tour): end at once rather than
  // leave the app inert behind an invisible tour.
  useEffect(() => {
    if (steps.length === 0) onEnd();
  }, [steps.length, onEnd]);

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

  // Follow the target: window resize, scrolling, and layout changes that
  // resize or move it (a panel that fills in, a card above it closing). The
  // target moves when it, an ancestor or an ancestor's child changes size,
  // so all of those are observed.
  const found = rect !== null;
  useEffect(() => {
    if (!step) return;
    const target = document.querySelector(`[data-tour="${step.target}"]`);
    const remeasure = () =>
      setRect((old) => {
        const now = resolveTarget(step, document);
        return sameRect(old, now) ? old : now;
      });
    // Content that loads late (the library folders above the auto-apply
    // switch) can push the target out of the window after the first
    // scroll. Scroll it back, shortly after the layout settles, unless the
    // user has scrolled by hand during this step.
    let userScrolled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onWheel = () => {
      userScrolled = true;
    };
    const layoutChanged = () => {
      remeasure();
      if (userScrolled || !target) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        const r = target.getBoundingClientRect();
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        if (!userScrolled && r.height > 0 && visibleShare(r, viewport) < 0.9)
          // Centred: "nearest" would leave it flush with the edge, its
          // spotlight cut off.
          target.scrollIntoView({ block: "center" });
      }, SCROLL_SETTLE_MS);
    };
    window.addEventListener("resize", layoutChanged);
    window.addEventListener("scroll", remeasure, true);
    window.addEventListener("wheel", onWheel, { capture: true, passive: true });
    const observer = new ResizeObserver(layoutChanged);
    for (let el = target; el; el = el.parentElement) {
      observer.observe(el);
      for (const sibling of Array.from(el.parentElement?.children ?? []))
        observer.observe(sibling);
    }
    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", layoutChanged);
      window.removeEventListener("scroll", remeasure, true);
      window.removeEventListener("wheel", onWheel, true);
      observer.disconnect();
    };
  }, [step, found]);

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

  // The bubble is only transparent while it is placed, never hidden, so
  // the focus lands on the first try: on the main button, so Enter goes on.
  useEffect(() => {
    const bubble = bubbleRef.current;
    (bubble?.querySelector<HTMLElement>(".btn.primary") ?? bubble)?.focus();
  }, [index]);

  const next = useCallback(() => {
    if (last) onEnd();
    else setIndex((i) => i + 1);
  }, [last, onEnd]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onEnd();
      }
    };
    // Capture phase: ahead of any other Escape handler in the app.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onEnd]);

  if (!step) return null;
  const titleId = `tour-title-${index}`;
  const textId = `tour-text-${index}`;
  return (
    <div
      className="tour-layer"
      // A click on the dimmed area or on the bubble's text would move the
      // focus to the body or the bubble, where Enter does nothing: keep it.
      onMouseDown={keepFocusUnlessControl}
    >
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
        aria-describedby={textId}
        tabIndex={-1}
        onKeyDown={(e) => trapTab(e, bubbleRef.current)}
        style={
          pos
            ? { left: pos.left, top: pos.top }
            : { left: 0, top: 0, opacity: 0, pointerEvents: "none" }
        }
      >
        <div className="tour-count muted">
          {t.tour.step(index + 1, steps.length)}
        </div>
        <h3 id={titleId}>{step.title}</h3>
        <p id={textId}>{step.text}</p>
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
