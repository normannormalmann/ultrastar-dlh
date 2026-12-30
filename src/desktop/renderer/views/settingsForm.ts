// The saved-with-a-button part of the settings form, and whether it holds
// changes not saved yet. Pure, so the dirty check is testable.
import type { AppConfig } from "../../../core/storage/config.ts";

export type SettingsForm = {
  browser: string;
  genreProvider: string;
  lastfmApiKey: string;
  folderLayout: string;
  downloadConcurrency: number;
  videoQuality: string;
};

/** The form as the config fills it, with the form's own defaults. */
export const formFromConfig = (config: AppConfig | null): SettingsForm => ({
  browser: config?.browser ?? "edge",
  genreProvider: config?.genreProvider ?? "deezer",
  lastfmApiKey: config?.lastfmApiKey ?? "",
  folderLayout: config?.folderLayout ?? "flat",
  downloadConcurrency: config?.downloadConcurrency ?? 3,
  videoQuality: config?.videoQuality ?? "1080",
});

/** Whether the form differs from the saved config. */
export const settingsFormDirty = (
  form: SettingsForm,
  config: AppConfig | null,
): boolean => {
  const saved = formFromConfig(config);
  return (Object.keys(saved) as Array<keyof SettingsForm>).some(
    (key) => form[key] !== saved[key],
  );
};
