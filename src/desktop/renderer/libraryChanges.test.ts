import { expect, test } from "bun:test";
import { notifySongFilesRestored, onSongFilesRestored } from "./libraryChanges.ts";

test("subscribers hear of restored song files until they unsubscribe", () => {
  let heard = 0;
  const stop = onSongFilesRestored(() => heard++);
  notifySongFilesRestored();
  stop();
  notifySongFilesRestored();
  expect(heard).toBe(1);
});
