// A trash restore, a USDB undo or a USDB apply changes song files. The song
// list follows by itself; the library check's report is a snapshot and has
// to be told (it is then marked stale, not checked again: a full check of a
// large library takes long).
const listeners = new Set<() => void>();

export const onSongFilesChanged = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const notifySongFilesChanged = (): void => {
  for (const listener of listeners) listener();
};
