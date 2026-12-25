/**
 * localStorage for code that runs in an effect or on an ordinary action: a write that fails, as when
 * the storage is full, is logged and the app goes on. What could not be written stays readable until
 * the app restarts, so a store that reads its record back keeps its last change.
 */
import { createJSONStorage, type StateStorage } from 'zustand/middleware';
import { daemonScopedKey } from './daemon/daemon-scoped-storage';

const unwritten = new Map<string, string>();

export const guardedLocalStorage = {
  getItem: (name) => unwritten.get(name) ?? localStorage.getItem(name),
  setItem(name, value) {
    try {
      localStorage.setItem(name, value);
      unwritten.delete(name);
    } catch (error) {
      console.warn(`[storage] could not write ${name}`, error);
      unwritten.set(name, value);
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
