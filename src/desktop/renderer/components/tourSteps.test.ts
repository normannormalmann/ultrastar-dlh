import { expect, test } from "bun:test";
import { de } from "../i18n/de.ts";
import { en } from "../i18n/en.ts";
import { es } from "../i18n/es.ts";
import {
  basicTourSteps,
  hasNewsTour,
  newsTourSteps,
  placeBubble,
  resolveTarget,
  type TourStep,
  visibleShare,
} from "./tourSteps.ts";

const KATALOGE = { de, en, es };

const BASIC_TARGETS = [
  "nav-search",
  "nav-queue",
  "nav-downloaded",
  "nav-library",
  "nav-trash",
  "nav-create",
  "nav-repair",
  "nav-settings",
  "status-dots",
];

for (const [sprache, t] of Object.entries(KATALOGE)) {
  test(`basic tour has 9 steps in order (${sprache})`, () => {
    const steps = basicTourSteps(t);
    expect(steps.map((s) => s.target)).toEqual(BASIC_TARGETS);
    expect(steps.map((s) => s.view)).toEqual([
      "search",
      "queue",
      "downloaded",
      "library",
      "trash",
      "create",
      "repair",
      "settings",
      undefined,
    ]);
    for (const s of steps) {
      expect(s.title.trim()).not.toBe("");
      expect(s.text.trim()).not.toBe("");
    }
  });

  test(`news tour for 1.10.0 targets usdb-panel, nav-trash, auto-apply (${sprache})`, () => {
    const steps = newsTourSteps(t, "1.10.0");
    expect(steps.map((s) => [s.target, s.view])).toEqual([
      ["usdb-panel", "library"],
      ["nav-trash", "trash"],
      ["auto-apply", "settings"],
    ]);
    for (const s of steps) {
      expect(s.title.trim()).not.toBe("");
      expect(s.text.trim()).not.toBe("");
    }
  });
}

test("unknown version → empty news tour", () => {
  expect(newsTourSteps(de, "0.1.0")).toEqual([]);
});

const step: TourStep = { target: "nav-search", title: "x", text: "y" };
const rect = (width: number, height: number) =>
  ({ x: 10, y: 20, width, height, top: 20, left: 10, right: 10 + width, bottom: 20 + height }) as DOMRect;

test("resolveTarget returns null for a missing element", () => {
  let asked = "";
  const doc = {
    querySelector: (sel: string) => {
      asked = sel;
      return null;
    },
  } as Pick<Document, "querySelector">;
  expect(resolveTarget(step, doc)).toBeNull();
  expect(asked).toBe('[data-tour="nav-search"]');
});

test("resolveTarget returns null for a zero-size element", () => {
  const doc = {
    querySelector: () => ({ getBoundingClientRect: () => rect(0, 0) }),
  } as unknown as Pick<Document, "querySelector">;
  expect(resolveTarget(step, doc)).toBeNull();
});

test("resolveTarget returns the element's rect otherwise", () => {
  const r = rect(120, 30);
  const doc = {
    querySelector: () => ({ getBoundingClientRect: () => r }),
  } as unknown as Pick<Document, "querySelector">;
  expect(resolveTarget(step, doc)).toBe(r);
});

const VIEWPORT = { width: 1000, height: 700 };
const BUBBLE = { width: 300, height: 160 };
const box = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  width,
  height,
  right: left + width,
  bottom: top + height,
});

test("placeBubble centres the bubble without a target", () => {
  expect(placeBubble(null, BUBBLE, VIEWPORT)).toEqual({ left: 350, top: 270 });
});

test("placeBubble puts the bubble right of a sidebar item", () => {
  const p = placeBubble(box(10, 100, 200, 30), BUBBLE, VIEWPORT);
  expect(p).toEqual({ left: 224, top: 35 });
});

test("placeBubble flips to the left when there is no room on the right", () => {
  const p = placeBubble(box(800, 100, 150, 30), BUBBLE, VIEWPORT);
  expect(p.left).toBe(800 - 14 - 300);
});

test("placeBubble goes below a wide target and keeps inside the window", () => {
  const p = placeBubble(box(240, 600 - 400, 740, 100), BUBBLE, VIEWPORT);
  expect(p).toEqual({ left: 460, top: 314 });
});

test("placeBubble falls back to the bottom right corner for a huge target", () => {
  const p = placeBubble(box(0, 0, 1000, 700), BUBBLE, VIEWPORT);
  expect(p).toEqual({ left: 1000 - 300 - 12, top: 700 - 160 - 12 });
});

test("every language has as many tour steps and what's-new points as German", () => {
  for (const t of [en, es]) {
    expect(t.tour.basic.length).toBe(de.tour.basic.length);
    for (const v of Object.keys(de.whatsNew.versions) as Array<
      keyof typeof de.whatsNew.versions
    >) {
      expect(t.whatsNew.versions[v].points.length).toBe(
        de.whatsNew.versions[v].points.length,
      );
      expect(t.whatsNew.versions[v].tour.length).toBe(
        de.whatsNew.versions[v].tour.length,
      );
    }
  }
});

test("a version whose entry has no mini tour offers none", () => {
  const without = {
    ...de,
    whatsNew: {
      ...de.whatsNew,
      versions: {
        ...de.whatsNew.versions,
        "1.10.0": { points: ["x"], tour: [] },
      },
    },
  };
  expect(hasNewsTour(without, "1.10.0")).toBe(false);
  expect(hasNewsTour(de, "1.10.0")).toBe(true);
});

test("visibleShare: fully inside is 1, fully below the window is 0", () => {
  expect(visibleShare(box(10, 100, 200, 40), VIEWPORT)).toBe(1);
  expect(visibleShare(box(10, 720, 200, 40), VIEWPORT)).toBe(0);
});

test("visibleShare: half cut off at the bottom is 0.5", () => {
  expect(visibleShare(box(10, 680, 200, 40), VIEWPORT)).toBe(0.5);
});

test("visibleShare: a target taller than the window that fills it counts as visible", () => {
  expect(visibleShare(box(10, -100, 200, 1000), VIEWPORT)).toBe(1);
});
