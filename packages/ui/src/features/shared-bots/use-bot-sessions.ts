import { useEffect, useMemo, useState } from 'react';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { isOnScreen, onPollChange } from '../cloud/project-poll';
import { useOpenBot } from './api';
import type { Scope } from './audience';
import { accessLost, type BotLink } from './gateway';
import { shareLink } from './shared-link';
import type { BotSessionSummary } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

export type BotSessionEntry = BotSessionSummary & { bot: SharedBot; offline: boolean };
type ListState = { status: 'ready'; entries: BotSessionEntry[] } | { status: 'offline' | 'unavailable' };
type Known = { bot: SharedBot; status: ListState['status']; entries: BotSessionEntry[] };
export type BotListIssue = { bot: SharedBot; status: 'offline' | 'unavailable' };

const POLL = 10_000;
/** Each list is a request to the bot's worker, and one from there to Cloud. */
const AWAY_POLL = 60_000;
const watchers = new Set<(botId: string, seen: BotSessionSummary) => void>();
const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Reads a bot's list again at once when an open conversation is no longer in the state it was listed in. */
export function sawSession(botId: string, seen: BotSessionSummary): void {
  for (const tell of watchers) tell(botId, seen);
}

const sameState = (a: BotSessionSummary | undefined, b: BotSessionSummary) =>
  !!a?.running === !!b.running && !!a?.waiting === !!b.waiting;

/** Runs `read` again after each pause, one at a time, while the window is visible. */
function repeat(read: () => Promise<void>, pace: () => number) {
  let waiting = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  let running = false;
  let again = false;
  async function tick() {
    clearTimeout(timer);
    if (stopped || hidden()) return;
    if (running) return void (again = true);
    running = true;
    again = false;
    await read();
    running = false;
    if (!stopped && !hidden()) timer = setTimeout(() => void tick(), (waiting = again ? 0 : pace()));
  }
  return {
    now: () => void tick(),
    catchUp: () => {
      if (pace() < waiting) void tick();
    },
    stop: () => {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

function follow(link: BotLink, bot: SharedBot, mine: string, apply: (state: ListState) => void) {
  let listed: BotSessionSummary[] = [];
  let stopped = false;
  const answering = () => listed.some((s) => s.membershipId === mine && (s.running || s.waiting));
  async function read() {
    try {
      listed = await link.sessions();
      if (!stopped) apply({ status: 'ready', entries: listed.map((s) => ({ ...s, bot, offline: false })) });
    } catch (error) {
      if (!stopped) apply(accessLost(error) ? { status: 'ready', entries: [] } : { status: 'offline' });
    }
  }
  const loop = repeat(read, () => (isOnScreen(bot.projectId) || answering() ? POLL : AWAY_POLL));
  const saw = (botId: string, seen: BotSessionSummary) => {
    const known = listed.find((s) => s.id === seen.id);
    if (botId === bot.id && !sameState(known, seen)) loop.now();
  };
  watchers.add(saw);
  document.addEventListener('visibilitychange', loop.now);
  const unsubscribe = onPollChange(loop.catchUp);
  // The list is what still shows the conversation once the person leaves it.
  const unwatch = useOpenBot.subscribe(({ open }, prior) => {
    if (prior.open?.botId === bot.id && open !== prior.open) loop.now();
  });
  loop.now();
  return () => {
    stopped = true;
    loop.stop();
    unsubscribe();
    unwatch();
    watchers.delete(saw);
    document.removeEventListener('visibilitychange', loop.now);
    link.close();
  };
}

function start(
  { account, project }: Scope,
  bots: readonly SharedBot[],
  set: (bot: SharedBot, state: ListState) => void,
) {
  return bots.flatMap((bot) => {
    try {
      return [follow(shareLink(account, project, bot.id), bot, project.membershipId, (state) => set(bot, state))];
    } catch {
      set(bot, { status: 'unavailable' });
      return [];
    }
  });
}

function known(bot: SharedBot, state: ListState, prior?: Known): Known {
  if (state.status === 'ready') return { bot, ...state };
  const kept = state.status === 'offline' ? (prior?.entries ?? []) : [];
  return { bot, status: state.status, entries: kept.map((entry) => ({ ...entry, offline: true })) };
}

/** Lists every bot's sessions. The ones last read from a worker that went offline stay, marked as offline. */
export function useBotSessions(scope: Scope | undefined, bots: readonly SharedBot[]) {
  const [byBot, setByBot] = useState<Record<string, Known>>({});
  const ids = bots.map((b) => `${b.id}\n${b.name}`).join('\0');
  useEffect(() => {
    if (!scope) return;
    const stops = start(scope, bots, (bot, state) =>
      setByBot((all) => ({ ...all, [bot.id]: known(bot, state, all[bot.id]) })),
    );
    return () => {
      stops.forEach((stop) => stop());
      setByBot({});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids covers the bots read
  }, [scope?.account, scope?.project.id, scope?.project.membershipId, ids]);
  return useMemo(() => {
    const lists = Object.values(byBot);
    return {
      entries: lists.flatMap((list) => list.entries).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      issues: lists.flatMap(({ bot, status }): BotListIssue[] => (status === 'ready' ? [] : [{ bot, status }])),
    };
  }, [byBot]);
}
