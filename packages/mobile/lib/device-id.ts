import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';

const KEY = 'mainframe.deviceUuid';
let cached: string | null = null;
let pending: Promise<string> | null = null;

export async function getDeviceUuid(): Promise<string> {
  if (cached) return cached;
  if (pending) return pending;
  pending = (async () => {
    const existing = await SecureStore.getItemAsync(KEY);
    if (existing) {
      cached = existing;
      return existing;
    }
    const fresh = Crypto.randomUUID();
    await SecureStore.setItemAsync(KEY, fresh);
    cached = fresh;
    return fresh;
  })();
  try {
    return await pending;
  } finally {
    pending = null;
  }
}
