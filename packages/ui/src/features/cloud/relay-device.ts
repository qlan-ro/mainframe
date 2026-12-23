import {
  createRelayDevice,
  relayRefusal,
  type RelayRefusal,
} from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import { getHost } from '@/lib/host';

/** The local worker won't trust the other device. `refusal` is null when an invitation link doesn't match its sender. */
export class RelayRefused extends Error {
  constructor(readonly refusal: RelayRefusal | null) {
    super('This device isn’t trusted.');
  }
}

export async function localRelay(path: string, input?: unknown, signal?: AbortSignal) {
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
  if (response.status === 409 || response.status === 422)
    throw new RelayRefused(relayRefusal(await response.json().catch(() => null)));
  if (!response.ok) throw new Error('Could not connect to the local worker.');
  return response;
}

export const relayDevice = createRelayDevice(async (path, input) => {
  const response = await localRelay(path, input);
  return ((await response.json()) as { data: unknown }).data;
});
