import type { Device } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import { getHost } from '@/lib/host';

export class KeyChanged extends Error {
  constructor() {
    super('The device key changed. Verify the new key with your teammate before sharing again.');
  }
}

export async function localRelay(path: 'device' | 'inviter' | 'view', input?: unknown, signal?: AbortSignal) {
  const port = await getHost().daemon.port();
  if (!Number.isInteger(port) || !port) throw new Error('The local worker is unavailable.');
  const response = await fetch(`http://127.0.0.1:${port}/api/relay/${path}`, {
    method: input === undefined ? 'GET' : 'POST',
    signal,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    ...(input === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }),
  });
  if (response.status === 409) throw new KeyChanged();
  if (!response.ok) throw new Error('Could not connect to the local worker.');
  return response;
}

export const relayDevice: Device = {
  async identity() {
    const response = await localRelay('device');
    const { data } = (await response.json()) as { data: { publicKey: string; fingerprint: string } };
    return data;
  },
  async verify(inviter, fingerprint) {
    await localRelay('inviter', { inviter, fingerprint });
  },
};
