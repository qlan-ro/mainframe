import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { audienceText } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import { sharedBotVoiceSource } from '@qlan-ro/mainframe-client-core/voice/shared-bot-source';
import type { Account } from '../cloud/account';
import type { SharedProject } from '../shared-bots/directory';
import { botOrigin } from '../shared-bots/endpoint';
import { connectBot } from '../shared-bots/gateway';

export const sharedBotSource = (
  account: Account,
  entry: SharedProject,
  bot: SharedBot,
  onOnline: (online: boolean) => void,
) =>
  sharedBotVoiceSource({
    transport: account.transport,
    project: entry.project,
    bot,
    connect: (bots) => connectBot(bots, bot.id, botOrigin(bot.id)),
    readers: (current) => audienceText(entry, current),
    onOnline,
  });
