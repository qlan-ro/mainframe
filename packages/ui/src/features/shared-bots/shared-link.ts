import type { CloudProject, CloudTransport } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Account } from '../cloud/account';
import { botOrigin } from './endpoint';
import { connectBot, type BotLink } from './gateway';

type Seat = Pick<CloudProject, 'id' | 'membershipId'>;

const links = new WeakMap<CloudTransport, Map<string, { link: BotLink; users: number }>>();

/**
 * This app's one link to a bot, and so its one access ticket: the sidebar, an open
 * conversation and every consult card use it together. It closes with its last user.
 * Throws when this build has no address for the bot.
 */
export function shareLink(account: Account, project: Seat, botId: string): BotLink {
  const mine = links.get(account.transport) ?? new Map<string, { link: BotLink; users: number }>();
  links.set(account.transport, mine);
  const key = JSON.stringify([project.id, project.membershipId, botId]);
  const entry = mine.get(key) ?? {
    link: connectBot(createCloudBotsApi(account.transport, project.id), botId, botOrigin(botId)),
    users: 0,
  };
  entry.users++;
  mine.set(key, entry);
  let open = true;
  return {
    ...entry.link,
    close() {
      if (!open) return;
      open = false;
      if (--entry.users > 0) return;
      mine.delete(key);
      entry.link.close();
    },
  };
}
