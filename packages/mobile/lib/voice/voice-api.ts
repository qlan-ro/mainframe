import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createVoiceApi, voiceErrorCode, type VoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import type { VoiceEngineDeps } from '@qlan-ro/mainframe-client-core/voice/ports';
import { isDisconnected, useServersStore, type Server } from '../../store/servers';
import { getToken, normalizeUrl } from '../auth';

const STATUS_WAIT_MS = 8_000;
/** A ten-minute recording has to travel and be written down. */
const WORK_WAIT_MS = 90_000;

type EngineApi = VoiceEngineDeps['api'];

function timedFetch(waitMs: number): ClientFetch {
  return async (url, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), waitMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal, credentials: 'omit' });
    } finally {
      clearTimeout(timer);
    }
  };
}

async function client({ id, host }: Server, waitMs: number): Promise<VoiceApi> {
  const token = await getToken(id);
  if (!token) throw new Error('Pair this worker again.');
  const baseUrl = normalizeUrl(host).replace(/\/+$/, '');
  return createVoiceApi(createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => token }, timedFetch(waitMs)));
}

/** The chat's own worker first, then the person's other paired ones. */
function candidates(first: string | null): Server[] {
  const { servers } = useServersStore.getState();
  const usable = servers.filter(({ id }) => !isDisconnected(id));
  return [...usable.filter(({ id }) => id === first), ...usable.filter(({ id }) => id !== first)];
}

/**
 * Voice through the paired worker that holds the person's OpenAI key. This phone never has the key, and the
 * worker of the chat never sees the audio unless it is that worker.
 */
export function createPhoneVoiceApi(chatWorker: () => string | null): EngineApi {
  let keyWorker: Server | null = null;
  const sessions = new Map<string, Server>();
  const holder = () => {
    if (!keyWorker) throw new Error('No worker with a voice key was found.');
    return keyWorker;
  };
  return {
    async status() {
      const asked = candidates(chatWorker()).map((server) => ({
        server,
        answer: client(server, STATUS_WAIT_MS).then((api) => api.status()),
      }));
      const answers = await Promise.allSettled(asked.map(({ answer }) => answer));
      const answered = answers.flatMap((result, index) =>
        result.status === 'fulfilled' ? [{ server: asked[index]!.server, status: result.value }] : [],
      );
      const found = answered.find(({ status }) => status.hasKey) ?? answered[0];
      if (!found) {
        const reasons = answers.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
        throw reasons.find((reason) => voiceErrorCode(reason)) ?? new Error('No worker answered.');
      }
      keyWorker = found.server;
      return found.status;
    },
    async startLive(input) {
      const server = holder();
      const session = await (await client(server, WORK_WAIT_MS)).startLive(input);
      sessions.set(session.sessionId, server);
      return session;
    },
    async endLive(sessionId) {
      const server = sessions.get(sessionId) ?? holder();
      sessions.delete(sessionId);
      await (await client(server, STATUS_WAIT_MS)).endLive(sessionId);
    },
    async transcribe(recording) {
      return (await client(holder(), WORK_WAIT_MS)).transcribe(recording);
    },
  };
}
