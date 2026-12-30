import type { CloudProject, CloudTransport } from '../api/cloud';
import { createCloudBotsApi, type CloudBotsApi, type SharedBot } from '../api/cloud-bots';
import { createCloudProjectSettingsApi } from '../api/cloud-project-settings';
import type { BotLink } from '../api/shared-bot-link';
import { poller, type SessionState } from '../api/shared-bot-poller';
import type { VoiceSharedBotSource } from './shared-bot-target';

export interface SharedBotAccess {
  readonly transport: CloudTransport;
  readonly project: Pick<CloudProject, 'id' | 'membershipId'>;
  readonly bot: SharedBot;
  /** The client's own line to the bot's worker. */
  connect(bots: CloudBotsApi): BotLink;
  /** Who reads the conversation, in words such as "Everyone with access to the build worker". */
  readers(bot: SharedBot): string;
  /** Whether the bot's worker answers. */
  onOnline?(online: boolean): void;
}

/** Polls the bot by itself: the bot's screen may be gone while the person still talks. */
export function sharedBotVoiceSource(access: SharedBotAccess): VoiceSharedBotSource {
  const { transport, project, bot } = access;
  const bots = createCloudBotsApi(transport, project.id);
  const settings = createCloudProjectSettingsApi(transport, project.id);
  const listeners = new Set<() => void>();
  let state: SessionState = { status: 'loading' };
  let polling: ReturnType<typeof poller> | null = null;
  /** Words can be sent again after voice ended, when the polled connection is closed for good. */
  const withLink = async <T>(use: (link: BotLink) => Promise<T>): Promise<T> => {
    if (polling) return use(polling.state.link);
    const link = access.connect(bots);
    try {
      return await use(link);
    } finally {
      link.close();
    }
  };
  const receive = (next: SessionState) => {
    state = next;
    if (next.status === 'offline' || next.status === 'ready') access.onOnline?.(next.status === 'ready');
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
        polling = poller(access.connect(bots), project.membershipId, undefined, receive);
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
      return { revision: current.audienceRevision, readers: access.readers(current) };
    },
    allowed: async () => (await settings.read()).sharedBotVoice,
  };
}
