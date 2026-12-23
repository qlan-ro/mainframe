import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { createCloudProjectSettingsApi } from '@qlan-ro/mainframe-client-core/api/cloud-project-settings';
import { poller, type SessionState } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';
import type { VoiceSharedBotSource } from '@qlan-ro/mainframe-client-core/voice/shared-bot-target';
import type { Account } from '../cloud/account';
import { audienceText, type SharedProject } from '../shared-bots/directory';
import { botOrigin } from '../shared-bots/endpoint';
import { connectBot } from '../shared-bots/gateway';

/** Voice polls the bot by itself: the bot's screen may be gone while the person still talks. */
export function sharedBotSource(account: Account, entry: SharedProject, bot: SharedBot): VoiceSharedBotSource {
  const bots = createCloudBotsApi(account.transport, entry.project.id);
  const settings = createCloudProjectSettingsApi(account.transport, entry.project.id);
  const link = connectBot(bots, bot.id, botOrigin(bot.id));
  const listeners = new Set<() => void>();
  let state: SessionState = { status: 'loading' };
  let polling: ReturnType<typeof poller> | null = null;
  const receive = (next: SessionState) => {
    state = next;
    listeners.forEach((listener) => listener());
  };
  return {
    botId: bot.id,
    link: {
      async send(message) {
        const sent = await link.send(message);
        if (polling) polling.state.id ??= sent.id;
        return sent;
      },
      stop: (sessionId) => link.stop(sessionId),
    },
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      if (!polling) {
        polling = poller(link, entry.project.membershipId, undefined, receive);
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
    allowed: async () => (await settings.read()).sharedBotVoice,
  };
}
