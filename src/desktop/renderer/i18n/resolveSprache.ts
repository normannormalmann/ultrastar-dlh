// The UI language rule, shared by the renderer and the main process (which
// has no navigator and no React).
import type { Sprache } from "./index.tsx";

/**
 * The configured language; without one (or an unknown value) the system's,
 * and German when that is neither English nor Spanish.
 */
export const resolveSprache = (
  configured: string | undefined,
  systemLocale: string,
): Sprache => {
  if (configured === "de" || configured === "en" || configured === "es")
    return configured;
  const system = systemLocale.slice(0, 2);
  return system === "en" || system === "es" ? system : "de";
};
