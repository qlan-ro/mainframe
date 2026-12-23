import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createVoiceApi, voiceErrorCode, type VoiceApi } from '@qlan-ro/mainframe-client-core/api/voice';
import type { VoiceEngineDeps } from '@qlan-ro/mainframe-client-core/voice/ports';
import type { VoiceStatus } from '@qlan-ro/mainframe-types';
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

interface Answer {
  readonly server: Server;
  readonly status: VoiceStatus;
}

const ask = (server: Server): Promise<Answer | { readonly reason: unknown }> =>
  client(server, STATUS_WAIT_MS)
    .then((api) => api.status())
    .then(
      (status) => ({ server, status }),
      (reason: unknown) => ({ reason }),
    );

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
  const choose = ({ server, status }: Answer) => {
    keyWorker = server;
    return status;
  };
  return {
    async status() {
      const reasons: unknown[] = [];
      let keyless: Answer | undefined;
      // All are asked at once and heard in order, so an offline worker holds up only those after it.
      for (const answer of candidates(chatWorker()).map(ask)) {
        const heard = await answer;
        if ('reason' in heard) reasons.push(heard.reason);
        else if (heard.status.hasKey) return choose(heard);
        else keyless ??= heard;
      }
      if (keyless) return choose(keyless);
      throw reasons.find((reason) => voiceErrorCode(reason)) ?? new Error('No worker answered.');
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
