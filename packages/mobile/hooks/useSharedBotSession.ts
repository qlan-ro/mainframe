import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Account } from '../lib/cloud/account';
import { botOrigin } from '../lib/shared-bots/endpoint';
import { accessLost, connectBot, type BotLink } from '../lib/shared-bots/gateway';
import { errorText, type BotDecision, type BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

export type SessionState =
  | { status: 'loading' }
  | { status: 'ready'; session?: BotSession }
  | { status: 'offline' }
  | { status: 'lost'; message: string };

const FAST = 1500;
const SLOW = 5000;
export const LOST = 'You no longer have access to this shared bot.';

type Poller = { link: BotLink; id?: string; poll: () => void };

function poller(link: BotLink, mine: string, first: string | undefined, apply: (s: SessionState) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;
  const state: Poller = { link, id: first, poll: () => void tick() };
  async function read() {
    state.id ??= (await link.sessions()).find((s) => s.kind === 'direct' && s.membershipId === mine)?.id;
    return state.id ? link.session(state.id) : undefined;
  }
  async function tick() {
    if (running) return void (again = true);
    running = true;
    clearTimeout(timer);
    let delay: number | undefined = SLOW;
    try {
      const session = await read();
      apply({ status: 'ready', session });
      delay = session?.running ? FAST : SLOW;
    } catch (error) {
      if (accessLost(error)) delay = undefined;
      apply(accessLost(error) ? { status: 'lost', message: LOST } : { status: 'offline' });
    }
    running = false;
    if (again) {
      again = false;
      return tick();
    }
    if (delay) timer = setTimeout(() => void tick(), delay);
  }
  return { state, stop: () => clearTimeout(timer) };
}

type Scope = { account: Account; projectId: string; membershipId: string };

export function useSharedBotSession({ account, projectId, membershipId }: Scope, bot: SharedBot, sessionId?: string) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const current = useRef<Poller | undefined>(undefined);
  const origin = useMemo(() => {
    try {
      return { url: botOrigin(bot.id) };
    } catch (error) {
      return { error: errorText(error, LOST) };
    }
  }, [bot.id]);
  useEffect(() => {
    if (!origin.url) return;
    let live = true;
    const link = connectBot(createCloudBotsApi(account.transport, projectId), bot.id, origin.url);
    const p = poller(link, membershipId, sessionId, (next) => live && setState(next));
    current.current = p.state;
    p.state.poll();
    return () => {
      live = false;
      p.stop();
      link.close();
      current.current = undefined;
      setState({ status: 'loading' });
    };
  }, [account, projectId, membershipId, bot.id, sessionId, origin.url]);
  return { state: origin.error ? ({ status: 'lost', message: origin.error } as const) : state, ...useActions(current) };
}

function useActions(current: React.RefObject<Poller | undefined>) {
  const send = useCallback(
    async (question: string, requestId: string) => {
      const p = current.current;
      if (!p) throw new Error('This shared bot is unavailable.');
      const { id } = await p.link.send({ kind: 'direct', requestId, question });
      p.id ??= id;
      p.poll();
    },
    [current],
  );
  const act = useCallback(
    async (run: (link: BotLink, id: string) => Promise<void>) => {
      const p = current.current;
      if (!p?.id) throw new Error('This shared bot is unavailable.');
      try {
        await run(p.link, p.id);
      } finally {
        p.poll();
      }
    },
    [current],
  );
  const review = useCallback(
    async (permissionId: string) => {
      const p = current.current;
      if (!p?.id) throw new Error('This shared bot is unavailable.');
      return p.link.review(p.id, permissionId);
    },
    [current],
  );
  const stop = useCallback(() => act((link, id) => link.stop(id)), [act]);
  const decide = useCallback(
    (permissionId: string, decision: BotDecision) => act((link, id) => link.decide(id, permissionId, decision)),
    [act],
  );
  return { send, stop, decide, review };
}
