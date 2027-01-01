// The versions that have a what's-new entry. Main decides the start screen
// from this list; the renderer catalog's `whatsNew.versions` keys are typed
// from it, so the two cannot drift apart. Add a version here when its
// release gets an entry.
export const WHATS_NEW_VERSIONS = ["1.10.0", "1.10.1", "1.11.0"] as const;

export type WhatsNewVersion = (typeof WHATS_NEW_VERSIONS)[number];

/**
 * Compares major.minor.patch numerically ("1.9.0" < "1.10.0"). A suffix
 * such as "-beta.1" is ignored; a missing part counts as 0.
 */
export const compareVersions = (a: string, b: string): number => {
  const parts = (v: string) =>
    (v.split("-")[0] ?? "")
      .split(".")
      .map((p) => Number.parseInt(p, 10) || 0);
  const [pa, pb] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
};

/**
 * The entry "Neuigkeiten anzeigen" opens: the newest one not newer than the
 * app, so a patch release without its own entry shows its minor's.
 */
export const newsVersionFor = <V extends string>(
  appVersion: string,
  versions: readonly V[],
): V | null =>
  versions
    .filter((v) => compareVersions(v, appVersion) <= 0)
    .sort(compareVersions)
    .at(-1) ?? null;
