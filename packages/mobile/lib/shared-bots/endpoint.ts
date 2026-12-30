import { sharedBotOrigin } from '@qlan-ro/mainframe-client-core/api/shared-bot-host';

export function botOrigin(botId: string, domain = process.env.EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN) {
  return sharedBotOrigin(botId, domain);
}
