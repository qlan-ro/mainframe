import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { poller, type SessionState } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';
import type { VoiceSharedBotSource } from '@qlan-ro/mainframe-client-core/voice/shared-bot-target';
import type { Account } from '../cloud/account';
import { audienceText, type SharedProject } from '../shared-bots/directory';
import { botOrigin } from '../shared-bots/endpoint';
import { connectBot, type BotLink } from '../shared-bots/gateway';

/** Voice polls the bot by itself: the bot's screen may be gone while the person still talks. */
export function sharedBotSource(
  account: Account,
  entry: SharedProject,
  bot: SharedBot,
  /** Whether the bot's worker answers. */
  onOnline: (online: boolean) => void,
): VoiceSharedBotSource {
  const bots = createCloudBotsApi(account.transport, entry.project.id);
  const connect = () => connectBot(bots, bot.id, botOrigin(bot.id));
  const listeners = new Set<() => void>();
  let state: SessionState = { status: 'loading' };
  let polling: ReturnType<typeof poller> | null = null;
  /** Words can be sent again after voice ended, when the polled connection is closed for good. */
  const withLink = async <T>(use: (link: BotLink) => Promise<T>): Promise<T> => {
    if (polling) return use(polling.state.link);
    const link = connect();
    try {
      return await use(link);
    } finally {
      link.close();
    }
  };
  const receive = (next: SessionState) => {
    state = next;
    if (next.status === 'offline' || next.status === 'ready') onOnline(next.status === 'ready');
    listeners.forEach((listener) => listener());
  };
  return {
    botId: bot.id,
    link: {
      async send(message) {
        const sent = await withLink((link) => link.send(message));
        if (polling) polling.state.id ??= sent.id;
        return sent;
      },
      stop: (sessionId) => withLink((link) => link.stop(sessionId)),
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (!polling) {
        polling = poller(connect(), entry.project.membershipId, undefined, receive);
        polling.state.poll();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size > 0) return;
        polling?.stop();
        polling = null;
      };
    },
    refresh: () => void polling?.state.poll(),
    async audience() {
      const current = (await bots.list()).find(({ id }) => id === bot.id);
      if (!current) throw new Error('This shared bot is no longer shared with you.');
      return { revision: current.audienceRevision, readers: audienceText(entry, current.workerId) };
    },
  };
}
