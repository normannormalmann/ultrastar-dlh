/**
 * Passes on at most one progress value per interval, so a long run does not
 * flood the window. A new phase always goes through.
 */
export const throttleProgress = <P extends { phase: string }>(
  send: (progress: P) => void,
  intervalMs = 100,
  now: () => number = Date.now,
): ((progress: P) => void) => {
  let last = Number.NEGATIVE_INFINITY;
  let phase: string | undefined;
  return (progress) => {
    const time = now();
    if (progress.phase === phase && time - last < intervalMs) return;
    last = time;
    phase = progress.phase;
    send(progress);
  };
};
