import type { CloudBotsApi } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { connectSharedBot, type SharedBotSend } from '@qlan-ro/mainframe-client-core/api/shared-bot-link';

export { accessLost, type BotLink } from '@qlan-ro/mainframe-client-core/api/shared-bot-link';

function fetchSend(fetcher: typeof fetch): SharedBotSend {
  return async (url, { method, ticket, body }, signal) => {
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
    return { status: response.status, body: result };
  };
}

export function connectBot(
  api: Pick<CloudBotsApi, 'access' | 'release'>,
  botId: string,
  origin: string,
  fetcher: typeof fetch = fetch,
) {
  return connectSharedBot(api, botId, origin, fetchSend(fetcher));
}
