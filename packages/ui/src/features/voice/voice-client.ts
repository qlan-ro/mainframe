import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createVoiceApi, type VoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { workerApi } from '@/features/projects/placement/worker-client';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getHost } from '@/lib/host';

const ANSWER_WAIT_MS = 8_000;

const timedFetch: ClientFetch = (url, init) =>
  browserFetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_WAIT_MS) });

/** This computer's daemon holds the key and pays for voice, whichever worker the chat runs on. */
async function client(fetcher: ClientFetch = browserFetch): Promise<VoiceApi> {
  const host = getHost();
  const [port, token] = await Promise.all([host.daemon.port(), host.app.getLocalVoiceToken()]);
  const endpoint = { getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token };
  return createVoiceApi(createHttpClient(endpoint, fetcher));
}

export const voiceApi: Pick<VoiceApi, 'status' | 'startLive' | 'endLive' | 'transcribe'> = {
  status: async () => (await client()).status(),
  startLive: async (input) => (await client()).startLive(input),
  endLive: async (sessionId) => (await client()).endLive(sessionId),
  transcribe: async (recording) => (await client()).transcribe(recording),
};

/** A key may cross the network only encrypted. An SSH worker is reached through a port of this computer. */
export class InsecureWorker extends Error {
  override name = 'InsecureWorker';
}

function refuseInsecure(baseUrl: string): void {
  const { protocol, hostname } = new URL(baseUrl);
  if (protocol !== 'https:' && hostname !== '127.0.0.1') throw new InsecureWorker();
}

/** The voice routes of one of this person's own workers, through the pairing it already has. */
async function keyClient(workerId: string, sendsKey = false): Promise<VoiceApi> {
  if (workerId === LOCAL_WORKER) return client(timedFetch);
  const { endpoint } = await workerApi(workerId);
  if (sendsKey) refuseInsecure(endpoint.baseUrl);
  return createVoiceApi(
    createHttpClient({ getBaseUrl: () => endpoint.baseUrl, getToken: () => endpoint.token }, timedFetch),
  );
}

export const hasVoiceKey = async (workerId: string) => (await (await keyClient(workerId)).status()).hasKey;

export const removeVoiceKey = async (workerId: string) => (await keyClient(workerId)).clearKey();

/** The one place a voice key is handed over, to this computer unless another worker is named. */
export async function saveVoiceKey(key: string, workerId: string = LOCAL_WORKER): Promise<void> {
  await (await keyClient(workerId, true)).setKey({ key: key.trim() });
}

/** How long the worker keeps what `saveVoiceKey` gives it: in memory, until it quits. */
export const KEY_LIFETIME = {
  here: 'Stays in memory on this Mac until Mainframe quits.',
  there: (worker: string) => `Stays in memory on ${worker} until Mainframe quits there.`,
  again: 'Mainframe asks for the key again after it restarts.',
};
