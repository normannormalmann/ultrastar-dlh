// The versions that have a what's-new entry. Main decides the start screen
// from this list; the renderer catalog's `whatsNew.versions` keys are typed
// from it, so the two cannot drift apart. Add a version here when its
// release gets an entry.
export const WHATS_NEW_VERSIONS = ["1.10.0"] as const;

export type WhatsNewVersion = (typeof WHATS_NEW_VERSIONS)[number];
