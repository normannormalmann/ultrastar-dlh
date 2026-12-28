import { useEffect, useState } from "react";
import type { ResolvedEntry } from "../../core/library/migrateEntries.ts";
import type { EventChannel, EventPayloads } from "../shared/ipcContract.ts";
import { followDownloaded } from "./views/libraryView.ts";

/** Subscribes to a main-process event channel; initialValue until the first event. */
export const useIpcEvent = <C extends EventChannel>(
  channel: C,
  initialValue: EventPayloads[C],
): EventPayloads[C] => {
  const [value, setValue] = useState<EventPayloads[C]>(initialValue);
  useEffect(() => {
    let active = true;
    let received = false;
    const off = window.ultrastar.on(channel, (value) => {
      received = true;
      setValue(value);
    });
    void window.ultrastar
      .getEventState(channel)
      .then((snapshot) => {
        if (
          active &&
          !received &&
          channel !== "event:error" &&
          snapshot !== undefined
        )
          setValue(snapshot);
      })
      .catch(() => {});
    return () => {
      active = false;
      off();
    };
  }, [channel]);
  return value;
};

/** The library list: full lists and deltas from main applied to the start value. */
export const useDownloadedEntries = (
  initial: ResolvedEntry[],
): ResolvedEntry[] => {
  const [entries, setEntries] = useState(initial);
  useEffect(() => followDownloaded(window.ultrastar, setEntries), []);
  return entries;
};
