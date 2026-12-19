import { useEffect, useState } from 'react';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Scope } from './audience';
import { botOrigin } from './endpoint';
import { accessLost, connectBot, type BotLink } from './gateway';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

export type BotSessionEntry = BotSessionSummary & { bot: SharedBot };
type ListState = { status: 'ready'; entries: BotSessionEntry[] } | { status: 'offline' | 'unavailable' };
export type BotListIssue = { bot: SharedBot; status: 'offline' | 'unavailable' };

const POLL = 10_000;
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function follow(link: BotLink, bot: SharedBot, apply: (state: ListState) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  async function tick() {
    clearTimeout(timer);
    if (stopped || running || hidden()) return;
    running = true;
    try {
      const sessions = await link.sessions();
      if (!stopped) apply({ status: 'ready', entries: sessions.map((s) => ({ ...s, bot })) });
    } catch (error) {
      if (!stopped) apply(accessLost(error) ? { status: 'ready', entries: [] } : { status: 'offline' });
    } finally {
      running = false;
    }
    if (!stopped && !hidden()) timer = setTimeout(() => void tick(), POLL);
  }
  const wake = () => void tick();
  document.addEventListener('visibilitychange', wake);
  void tick();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', wake);
    link.close();
  };
}

function start(scope: Scope, bots: readonly SharedBot[], set: (bot: SharedBot, state: ListState) => void) {
  const api = createCloudBotsApi(scope.account.transport, scope.project.id);
  return bots.flatMap((bot) => {
    try {
      return [follow(connectBot(api, bot.id, botOrigin(bot.id)), bot, (state) => set(bot, state))];
    } catch {
      set(bot, { status: 'unavailable' });
      return [];
    }
  });
}

/** Lists every bot's sessions; a bot whose list can't be confirmed shows no rows, only its issue. */
export function useBotSessions(scope: Scope | undefined, bots: readonly SharedBot[]) {
  const [byBot, setByBot] = useState<Record<string, { bot: SharedBot; state: ListState }>>({});
  const ids = bots.map((b) => `${b.id}\n${b.name}`).join('\0');
  useEffect(() => {
    if (!scope) return;
    const stops = start(scope, bots, (bot, state) => setByBot((all) => ({ ...all, [bot.id]: { bot, state } })));
    return () => {
      stops.forEach((stop) => stop());
      setByBot({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids covers the bots read
  }, [scope?.account, scope?.project.id, scope?.project.membershipId, ids]);
  const lists = Object.values(byBot);
  return {
    entries: lists
      .flatMap(({ state }) => (state.status === 'ready' ? state.entries : []))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    issues: lists.flatMap(({ bot, state }): BotListIssue[] =>
      state.status === 'ready' ? [] : [{ bot, status: state.status }],
    ),
  };
}
