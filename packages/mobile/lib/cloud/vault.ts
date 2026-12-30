import * as SecureStore from 'expo-secure-store';
import type { CloudProfile } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudChallenge } from '@qlan-ro/mainframe-client-core/api/cloud-auth';

export type SavedSession = { origin: string; refreshToken: string; expiresAt: number; profile?: CloudProfile };
export type SavedChallenge = { origin: string; challenge: CloudChallenge; deadline: number; invitation?: string };

type Saved = { cloud_session: SavedSession; cloud_sign_in: SavedChallenge };

let writes: Promise<unknown> = Promise.resolve();

/** In call order, so a late save never lands after the sign-out that follows it. */
function write(run: () => Promise<void>) {
  const done = writes.then(run);
  writes = done.catch((error: unknown) => console.warn('[cloud] secure storage failed:', error));
  return writes;
}

export function save<K extends keyof Saved>(key: K, value: Saved[K]) {
  return write(() => SecureStore.setItemAsync(key, JSON.stringify(value)));
}

export function forget(key: keyof Saved) {
  return write(() => SecureStore.deleteItemAsync(key));
}

/** A saved secret only ever goes back to the Cloud that issued it. */
export async function load<K extends keyof Saved>(key: K, origin: string): Promise<Saved[K] | null> {
  try {
    const saved = JSON.parse((await SecureStore.getItemAsync(key)) ?? 'null') as Saved[K] | null;
    const until = saved && ('deadline' in saved ? saved.deadline : saved.expiresAt);
    return saved?.origin === origin && until && until > Date.now() ? saved : null;
  } catch {
    return null;
  }
}
