import type { CloudBotsApi } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import {
  connectSharedBot,
  type SharedBotCall,
  type SharedBotSend,
} from '@qlan-ro/mainframe-client-core/api/shared-bot-link';

export { accessLost, type BotLink } from '@qlan-ro/mainframe-client-core/api/shared-bot-link';

const TIMEOUT = 15_000;

function fetchSend(fetcher: typeof fetch): SharedBotSend {
  return async (url, call, link) => {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(new DOMException('Timed out', 'TimeoutError')), TIMEOUT);
    const signal = AbortSignal.any([link, timeout.signal]);
    try {
      return await read(fetcher, url, call, signal);
    } finally {
      clearTimeout(timer);
    }
  };
}

async function read(fetcher: typeof fetch, url: string, { method, ticket, body }: SharedBotCall, signal: AbortSignal) {
  const response = await fetcher(url, {
    method,
    signal,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: {
      Authorization: `Bearer ${ticket}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result: unknown = await response.json().catch(() => null);
  signal.throwIfAborted();
  return { status: response.status, body: result };
}

export function connectBot(
  api: Pick<CloudBotsApi, 'access' | 'release'>,
  botId: string,
  origin: string,
  fetcher: typeof fetch = fetch,
) {
  return connectSharedBot(api, botId, origin, fetchSend(fetcher));
}
