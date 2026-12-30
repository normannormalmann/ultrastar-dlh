// Texts of the native "unsaved notes" dialog, in the UI language.
// Electron-free, so it is testable.
import { de } from "../renderer/i18n/de.ts";
import { en } from "../renderer/i18n/en.ts";
import { es } from "../renderer/i18n/es.ts";
import { resolveSprache } from "../renderer/i18n/resolveSprache.ts";

const CATALOGS = { de, en, es };

/** Options for dialog.showMessageBoxSync; button 1 discards. */
export const closeDialogOptions = (
  uiLanguage: string | undefined,
  systemLocale: string,
) => {
  const t = CATALOGS[resolveSprache(uiLanguage, systemLocale)].editor;
  return {
    type: "question" as const,
    buttons: [t.keepEditing, t.discardAndClose],
    defaultId: 0,
    cancelId: 0,
    message: t.discardQuestion,
  };
};
