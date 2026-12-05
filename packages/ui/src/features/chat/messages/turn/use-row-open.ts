import { useSyncExternalStore } from 'react';
import { disclosureStore } from './disclosure-store';

const NO_KEYS: readonly string[] = [];

/**
 * A row's open state: the viewer's choice, else the row's default.
 *
 * `earlierKeys`: keys the row may have had before. A run of calls is keyed by its first call, and an older page can
 * put an earlier call in front of it; the choice the viewer made under the key it had then still holds.
 */
export function useRowOpen(
  key: string,
  defaultOpen = false,
  earlierKeys: readonly string[] = NO_KEYS,
): { open: boolean; setOpen: (open: boolean) => void } {
  const choice = useSyncExternalStore(
    disclosureStore.subscribe,
    () => disclosureStore.get(key) ?? earlierKeys.map(disclosureStore.get).find((kept) => kept !== undefined),
    () => undefined,
  );
  return { open: choice ?? defaultOpen, setOpen: (next) => disclosureStore.set(key, next) };
}
