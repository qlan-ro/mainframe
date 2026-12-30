import type { CloudBotsApi } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { connectSharedBot } from '@qlan-ro/mainframe-client-core/api/shared-bot-link';
import { requestJson } from '../cloud/https';

export { accessLost, type BotLink } from '@qlan-ro/mainframe-client-core/api/shared-bot-link';

export function connectBot(api: Pick<CloudBotsApi, 'access' | 'release'>, botId: string, origin: string) {
  return connectSharedBot(api, botId, origin, (url, { method, ticket, body }, signal) =>
    requestJson(url, { method, token: ticket, body }, signal),
  );
}
