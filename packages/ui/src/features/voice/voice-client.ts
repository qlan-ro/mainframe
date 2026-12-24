import type { CredentialChange, CredentialRequest } from '@qlan-ro/mainframe-types';
import { createCredentialsApi } from '@qlan-ro/mainframe-client-core/api/credentials';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createVoiceApi, type VoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { workerApi } from '@/features/projects/placement/worker-client';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getHost } from '@/lib/host';

const ANSWER_WAIT_MS = 8_000;

const timedFetch: ClientFetch = (url, init) =>
  browserFetch(url, { ...init, signal: AbortSignal.timeout(ANSWER_WAIT_MS) });

async function localHttp(token: string | null, fetcher: ClientFetch) {
  const port = await getHost().daemon.port();
  return createHttpClient({ getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token }, fetcher);
}

/** This computer's daemon holds the key and pays for voice, whichever worker the chat runs on. */
const client = async (fetcher: ClientFetch = browserFetch): Promise<VoiceApi> =>
  createVoiceApi(await localHttp(await getHost().app.getLocalVoiceToken(), fetcher));

export const voiceApi: Pick<VoiceApi, 'status' | 'startLive' | 'endLive' | 'transcribe'> = {
  status: async () => (await client()).status(),
  startLive: async (input) => (await client()).startLive(input),
  endLive: async (sessionId) => (await client()).endLive(sessionId),
  transcribe: async (recording) => (await client()).transcribe(recording),
};

/** One of this person's other workers, through the pairing it already has. */
async function pairedHttp(workerId: string) {
  const { endpoint } = await workerApi(workerId);
  return createHttpClient({ getBaseUrl: () => endpoint.baseUrl, getToken: () => endpoint.token }, timedFetch);
}

const keyClient = async (workerId: string) =>
  workerId === LOCAL_WORKER ? client(timedFetch) : createVoiceApi(await pairedHttp(workerId));

const credentials = async (workerId: string) =>
  createCredentialsApi(await (workerId === LOCAL_WORKER ? localHttp(null, timedFetch) : pairedHttp(workerId)));

export const hasVoiceKey = async (workerId: string) => (await (await keyClient(workerId)).status()).hasKey;

export const removeVoiceKey = async (workerId: string) => (await keyClient(workerId)).clearKey();

const VOICE_KEY = {
  action: 'create',
  name: 'OpenAI voice',
  purpose: 'voice',
  hosts: ['api.openai.com'],
  access: 'read_write',
} satisfies CredentialChange;

const savedKey = async (api: ReturnType<typeof createCredentialsApi>) =>
  (await api.list()).find(({ purpose }) => purpose === 'voice');

/** Asks for a new key, or for another value of the one there is. The approval window takes the key itself. */
export async function askForVoiceKey(workerId: string): Promise<CredentialRequest> {
  const api = await credentials(workerId);
  try {
    return await api.ask(VOICE_KEY);
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.code !== 'voice_key_exists') throw error;
    const saved = await savedKey(api);
    if (!saved) throw error;
    return api.ask({ action: 'replace_value', credentialId: saved.id });
  }
}

/** Resolves while the request waits, and rejects with how it ended. */
export const readVoiceKeyRequest = async (workerId: string, id: string) => (await credentials(workerId)).request(id);

/** Whether the worker saved a key since `request` was made. A replaced key was there before, too. */
export async function savedSince(workerId: string, request: CredentialRequest): Promise<boolean> {
  const saved = await savedKey(await credentials(workerId));
  return saved !== undefined && Date.parse(saved.updatedAt) >= request.createdAt;
}

/** Lets the worker keep keys in a file without encryption, where it has no keychain. */
export const acceptPlaintext = async (workerId: string) => (await credentials(workerId)).acceptPlaintext(true);
