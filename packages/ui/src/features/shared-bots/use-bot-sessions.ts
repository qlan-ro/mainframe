import { useEffect, useState } from 'react';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Scope } from './audience';
import { botOrigin } from './endpoint';
import { accessLost, connectBot, type BotLink } from './gateway';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

export type BotSessionEntry = BotSessionSummary & { bot: SharedBot };

const POLL = 10_000;

function follow(link: BotLink, bot: SharedBot, apply: (entries: BotSessionEntry[]) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  async function tick() {
    try {
      const sessions = await link.sessions();
      if (!stopped) apply(sessions.map((s) => ({ ...s, bot })));
    } catch (error) {
      if (stopped) return;
      if (accessLost(error)) return apply([]);
    }
    if (!stopped) timer = setTimeout(() => void tick(), POLL);
  }
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
    link.close();
  };
}

export function useBotSessions(scope: Scope | undefined, bots: readonly SharedBot[]) {
  const [byBot, setByBot] = useState<Record<string, BotSessionEntry[]>>({});
  const ids = bots.map((b) => `${b.id}\n${b.name}`).join('\0');
  const account = scope?.account;
  const projectId = scope?.project.id;
  useEffect(() => {
    if (!account || !projectId) return;
    const api = createCloudBotsApi(account.transport, projectId);
    const stops = bots.flatMap((bot) => {
      try {
        const link = connectBot(api, bot.id, botOrigin(bot.id));
        return [follow(link, bot, (entries) => setByBot((all) => ({ ...all, [bot.id]: entries })))];
      } catch {
        return [];
      }
    });
    return () => {
      stops.forEach((stop) => stop());
      setByBot({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids covers the bots read
  }, [account, projectId, scope?.project.membershipId, ids]);
  return Object.values(byBot)
    .flat()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
