// The steps of the guided tours: where each one points (a `data-tour`
// attribute), which view it switches to, and its text from the catalog.
// DOM-free apart from resolveTarget, which takes the document as an argument.
import {
  WHATS_NEW_VERSIONS,
  type WhatsNewVersion,
} from "../../shared/whatsNewVersions.ts";
import type { TourStepText } from "../i18n/de.ts";
import type { Katalog } from "../i18n/index.tsx";
import type { ViewId } from "./Sidebar.tsx";

export type TourStep = {
  /** Value of the `data-tour` attribute the step points at. */
  target: string;
  /** The view to switch to before the step; none keeps the current one. */
  view?: ViewId;
  title: string;
  text: string;
};

type Place = Pick<TourStep, "target" | "view">;

/** In the order of the catalog's `tour.basic` texts. */
const BASIC: readonly Place[] = [
  { target: "nav-search", view: "search" },
  { target: "nav-queue", view: "queue" },
  { target: "nav-downloaded", view: "downloaded" },
  { target: "nav-library", view: "library" },
  { target: "nav-trash", view: "trash" },
  { target: "nav-create", view: "create" },
  { target: "nav-repair", view: "repair" },
  { target: "nav-settings", view: "settings" },
  { target: "status-dots" },
];

/** In the order of each version's `tour` texts in the catalog. */
const NEWS: Record<WhatsNewVersion, readonly Place[]> = {
  "1.10.0": [
    { target: "usdb-panel", view: "library" },
    { target: "nav-trash", view: "trash" },
    { target: "auto-apply", view: "settings" },
  ],
  // A fix release: points only, no tour.
  "1.10.1": [],
  // Points only: the recognition changed, not the screens.
  "1.11.0": [],
};

const zip = (places: readonly Place[], texts: readonly TourStepText[]) =>
  places.flatMap((place, i) => {
    const text = texts[i];
    return text ? [{ ...place, ...text }] : [];
  });

/** The tour for new users, over all sidebar sections and the status dots. */
export const basicTourSteps = (t: Katalog): TourStep[] =>
  zip(BASIC, t.tour.basic);

const isNewsVersion = (v: string): v is WhatsNewVersion =>
  (WHATS_NEW_VERSIONS as readonly string[]).includes(v);

/** The mini tour over what a version added; empty for a version without one. */
export const newsTourSteps = (t: Katalog, version: string): TourStep[] =>
  isNewsVersion(version)
    ? zip(NEWS[version], t.whatsNew.versions[version].tour)
    : [];

/** Whether a version's what's new has a mini tour to offer at all. */
export const hasNewsTour = (t: Katalog, version: string): boolean =>
  newsTourSteps(t, version).length > 0;

/**
 * Where the step's target sits on screen, or null when it is not rendered
 * or has no size (hidden): the bubble is then shown centred.
 */
export const resolveTarget = (
  step: TourStep,
  doc: Pick<Document, "querySelector">,
): DOMRect | null => {
  const el = doc.querySelector(`[data-tour="${step.target}"]`);
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
};

type Size = { width: number; height: number };
type Box = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;

/** Space between target and bubble, and the bubble's minimum window margin. */
const GAP = 14;
const MARGIN = 12;

const clamp = (v: number, min: number, max: number) =>
  Math.min(Math.max(v, min), Math.max(min, max));

/**
 * Where the bubble goes: right of the target (the sidebar case), else left,
 * below or above it; a target too big for any side gets the bubble in the
 * bottom right corner, no target gets it centred.
 */
export const placeBubble = (
  target: Box | null,
  bubble: Size,
  viewport: Size,
): { left: number; top: number } => {
  const { width: w, height: h } = bubble;
  const { width: vw, height: vh } = viewport;
  if (!target)
    return {
      left: Math.round((vw - w) / 2),
      top: Math.round((vh - h) / 2),
    };
  const midY = clamp(target.top + target.height / 2 - h / 2, MARGIN, vh - h - MARGIN);
  const midX = clamp(target.left + target.width / 2 - w / 2, MARGIN, vw - w - MARGIN);
  if (target.right + GAP + w <= vw - MARGIN)
    return { left: target.right + GAP, top: midY };
  if (target.left - GAP - w >= MARGIN)
    return { left: target.left - GAP - w, top: midY };
  if (target.bottom + GAP + h <= vh - MARGIN)
    return { left: midX, top: target.bottom + GAP };
  if (target.top - GAP - h >= MARGIN)
    return { left: midX, top: target.top - GAP - h };
  return { left: vw - w - MARGIN, top: vh - h - MARGIN };
};

/**
 * How much of the target is on screen, 0 to 1. A target bigger than the
 * window counts as fully visible once it fills the window in that axis.
 */
export const visibleShare = (target: Box, viewport: Size): number => {
  const axis = (start: number, end: number, size: number, room: number) => {
    const seen = Math.min(end, room) - Math.max(start, 0);
    return seen <= 0 ? 0 : seen / Math.min(size, room);
  };
  return (
    axis(target.left, target.right, target.width, viewport.width) *
    axis(target.top, target.bottom, target.height, viewport.height)
  );
};
