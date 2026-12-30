import { expect, test } from "bun:test";
import { formFromConfig, settingsFormDirty } from "./settingsForm.ts";

const config = {
  downloadDir: "D:/Songs",
  browser: "firefox",
  genreProvider: "lastfm",
  lastfmApiKey: "k",
  folderLayout: "artist",
  downloadConcurrency: 2,
  videoQuality: "720",
};

test("a form straight from the config is not dirty", () => {
  expect(settingsFormDirty(formFromConfig(config), config)).toBe(false);
  expect(settingsFormDirty(formFromConfig(null), null)).toBe(false);
});

test("missing config values fall back to the form defaults", () => {
  expect(formFromConfig({ downloadDir: "", browser: "edge" })).toEqual({
    browser: "edge",
    genreProvider: "deezer",
    lastfmApiKey: "",
    folderLayout: "flat",
    downloadConcurrency: 3,
    videoQuality: "1080",
  });
});

test("any changed field makes the form dirty", () => {
  const form = formFromConfig(config);
  expect(settingsFormDirty({ ...form, browser: "edge" }, config)).toBe(true);
  expect(settingsFormDirty({ ...form, downloadConcurrency: 3 }, config)).toBe(
    true,
  );
  expect(settingsFormDirty({ ...form, lastfmApiKey: "" }, config)).toBe(true);
});
