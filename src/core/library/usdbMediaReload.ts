// src/core/library/usdbMediaReload.ts
// Which updates could bring video and sound along. A leaf module with type
// imports only, so the renderer can ask the same question as main.
import type { UsdbCategory, UsdbFact } from "./usdbClassify.ts";

/**
 * Media can be fetched again only when the update moves notes against the
 * audio: a GAP or onset shift, or a new #START/#END. Whether they are is the
 * user's choice per song; by default the text alone is taken over.
 */
export const needsMediaReload = (c: {
  category?: UsdbCategory;
  facts?: readonly UsdbFact[];
}): boolean =>
  c.category === "timing" &&
  (c.facts ?? []).some(
    (f) =>
      f.code === "gapShift" ||
      f.code === "onsetShift" ||
      (f.code === "timingHeader" &&
        ["START", "END"].includes(f.key.toUpperCase())),
  );
