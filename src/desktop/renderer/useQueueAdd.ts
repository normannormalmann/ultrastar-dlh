import { useEffect, useState } from "react";
import type { Song } from "../shared/ipcContract.ts";

const NOTICE_MS = 6000;

/**
 * Adds songs to the queue. skipped is the number the library already had,
 * shown for a few seconds (0: no notice).
 */
export const useQueueAdd = (): {
  queueAdd: (songs: Song[]) => void;
  skipped: number;
} => {
  const [result, setResult] = useState({ skipped: 0 });
  useEffect(() => {
    if (result.skipped === 0) return;
    const timer = setTimeout(() => setResult({ skipped: 0 }), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const queueAdd = (songs: Song[]): void => {
    void window.ultrastar
      .queueAdd(songs)
      .then((r) => setResult({ skipped: r.skippedExisting }));
  };
  return { queueAdd, skipped: result.skipped };
};
