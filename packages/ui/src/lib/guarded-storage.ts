/**
 * localStorage for code that runs in an effect or on an ordinary action: a write that fails, as when
 * the storage is full, is logged and the app goes on. What could not be written stays readable until
 * the app restarts or another window stores something newer, so a store that reads its record back
 * keeps its last change.
 */
import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { daemonScopedKey } from './daemon/daemon-scoped-storage';

/** `over` is what the storage held when the write failed. */
const unwritten = new Map<string, { value: string; over: string | null }>();

export const guardedLocalStorage = {
  getItem(name) {
    const stored = localStorage.getItem(name);
    const kept = unwritten.get(name);
    return kept?.over === stored ? kept.value : stored;
  },
  setItem(name, value) {
    try {
      localStorage.setItem(name, value);
      unwritten.delete(name);
    } catch (error) {
      console.warn(`[storage] could not write ${name}`, error);
      unwritten.set(name, { value, over: localStorage.getItem(name) });
    }
  },
  removeItem(name) {
    unwritten.delete(name);
    localStorage.removeItem(name);
  },
} satisfies StateStorage;

/** For a `persist()` store. */
export const guardedStorage = <S>() => createJSONStorage<S>(() => guardedLocalStorage);

/** For a `persist()` store with a record per worker. */
export const guardedScopedStorage = <S>() =>
  createJSONStorage<S>(() => ({
    getItem: (name) => guardedLocalStorage.getItem(daemonScopedKey(name)),
    setItem: (name, value) => guardedLocalStorage.setItem(daemonScopedKey(name), value),
    removeItem: (name) => guardedLocalStorage.removeItem(daemonScopedKey(name)),
  }));
