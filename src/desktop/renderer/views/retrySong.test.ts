import { expect, test } from "bun:test";
import { retrySong } from "./retrySong.ts";

const failed = {
  apiId: 7,
  artist: "A",
  title: "T",
  error: "boom",
  usdbUrl: "u",
  timestamp: "t",
};

test("a retried redownload is queued as a redownload again", () => {
  expect(retrySong({ ...failed, redownload: true })).toEqual({
    apiId: 7,
    artist: "A",
    title: "T",
    languages: [],
    redownload: true,
  });
  expect(retrySong(failed)).toEqual({
    apiId: 7,
    artist: "A",
    title: "T",
    languages: [],
  });
});
