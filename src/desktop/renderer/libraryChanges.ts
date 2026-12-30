// A trash restore or a USDB undo puts older song files back. The song list
// follows by itself; the library check's report is a snapshot and has to be
// told.
const listeners = new Set<() => void>();

export const onSongFilesRestored = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifySongFilesRestored = (): void => {
  for (const listener of listeners) listener();
};
