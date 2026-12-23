import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createVoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import { browserFetch } from '@/lib/api/browser-fetch';
import { getHost } from '@/lib/host';

/** This computer's daemon holds the key and pays for voice, whichever worker the chat runs on. */
async function client() {
  const host = getHost();
  const [port, token] = await Promise.all([host.daemon.port(), host.app.getLocalVoiceToken()]);
  const endpoint = { getBaseUrl: () => `http://127.0.0.1:${port}`, getToken: () => token };
  return createVoiceApi(createHttpClient(endpoint, browserFetch));
}

type Client = Awaited<ReturnType<typeof client>>;

export const voiceApi: Pick<Client, 'status' | 'startLive' | 'endLive' | 'transcribe'> = {
  status: async () => (await client()).status(),
  startLive: async (input) => (await client()).startLive(input),
  endLive: async (sessionId) => (await client()).endLive(sessionId),
  transcribe: async (recording) => (await client()).transcribe(recording),
};

/** The one place a voice key is handed over. The daemon keeps it in memory until it quits. */
export async function saveVoiceKey(key: string): Promise<void> {
  await (await client()).setKey({ key: key.trim() });
}
