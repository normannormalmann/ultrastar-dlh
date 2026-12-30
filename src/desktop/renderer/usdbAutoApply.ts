// src/desktop/renderer/usdbAutoApply.ts
// The "take over safe USDB updates automatically" setting: switched in the
// settings, read by the USDB update panel. Off unless the user switched it
// on, so a first check only reports. Kept in localStorage under the key the
// panel always used; storage failures only lose the preference.
import { useSyncExternalStore } from "react";

const STORAGE_KEY = "usdbUpdates.autoApply";
/** Same-window change notice: localStorage's own event only reaches other windows. */
const CHANGED = "usdbAutoApplyChanged";

export const loadAutoApply = (): boolean => {
  try {
    return localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
};

export const saveAutoApply = (value: boolean): void => {
  try {
    localStorage.setItem(STORAGE_KEY, String(value));
  } catch {
    // Only the preference is lost.
  }
  window.dispatchEvent(new Event(CHANGED));
};

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener(CHANGED, onChange);
  return () => window.removeEventListener(CHANGED, onChange);
};

/** The current setting, updated wherever it is switched. */
export const useAutoApply = (): boolean =>
  useSyncExternalStore(subscribe, loadAutoApply);
