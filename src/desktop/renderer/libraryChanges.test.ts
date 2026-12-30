import { expect, test } from "bun:test";
import { notifySongFilesChanged, onSongFilesChanged } from "./libraryChanges.ts";

test("subscribers hear of changed song files until they unsubscribe", () => {
  let heard = 0;
  const stop = onSongFilesChanged(() => heard++);
  notifySongFilesChanged();
  stop();
  notifySongFilesChanged();
  expect(heard).toBe(1);
});
