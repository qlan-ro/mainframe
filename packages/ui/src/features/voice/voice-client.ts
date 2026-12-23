import type { CredentialChange, CredentialRequest } from '@qlan-ro/mainframe-types';
import { createCredentialsApi } from '@qlan-ro/mainframe-client-core/api/credentials';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createVoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getHost } from '@/lib/host';

/** This computer's daemon holds the key and pays for voice, whichever worker the chat runs on. */
async function local(token: string | null) {
  const port = await getHost().daemon.port();
  return createHttpClient({ getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token }, browserFetch);
}

const client = async () => createVoiceApi(await local(await getHost().app.getLocalVoiceToken()));

const credentials = async () => createCredentialsApi(await local(null));

const VOICE_KEY = {
  action: 'create',
  name: 'OpenAI voice',
  purpose: 'voice',
  hosts: ['api.openai.com'],
  access: 'read_write',
} satisfies CredentialChange;

/** Asks for a new key, or for another value of the one there is. The approval window takes the key itself. */
export async function askForVoiceKey(): Promise<CredentialRequest> {
  const api = await credentials();
  try {
    return await api.ask(VOICE_KEY);
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.code !== 'voice_key_exists') throw error;
    const saved = (await api.list()).find(({ purpose }) => purpose === 'voice');
    if (!saved) throw error;
    return api.ask({ action: 'replace_value', credentialId: saved.id });
  }
}

/** Resolves while the request waits, and rejects with how it ended. */
export const readVoiceKeyRequest = async (id: string) => (await credentials()).request(id);

type Client = Awaited<ReturnType<typeof client>>;

export const voiceApi: Pick<Client, 'status' | 'startLive' | 'endLive' | 'transcribe'> = {
  status: async () => (await client()).status(),
  startLive: async (input) => (await client()).startLive(input),
  endLive: async (sessionId) => (await client()).endLive(sessionId),
  transcribe: async (recording) => (await client()).transcribe(recording),
};
