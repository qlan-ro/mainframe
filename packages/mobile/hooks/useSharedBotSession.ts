import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Account } from '../lib/cloud/account';
import { appVisibility } from '../lib/shared-bots/app-visibility';
import { botOrigin } from '../lib/shared-bots/endpoint';
import { connectBot, type BotLink } from '../lib/shared-bots/gateway';
import { errorText, type BotDecision } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

import { poller, LOST, type Poller, type SessionState } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';
export type { SessionState };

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
    const link = connectBot(createCloudBotsApi(account.transport, projectId), bot.id, origin.url);
    const p = poller(link, membershipId, sessionId, setState, appVisibility);
    current.current = p.state;
    p.state.poll();
    return () => {
      p.stop();
      current.current = undefined;
      setState({ status: 'loading' });
    };
  }, [account, projectId, membershipId, bot.id, sessionId, origin.url]);
  return {
    state: origin.error ? ({ status: 'lost', message: origin.error } as const) : state,
    ...useActions(current, bot.audienceRevision),
  };
}

function useActions(current: React.RefObject<Poller | undefined>, audienceRevision: number) {
  const send = useCallback(
    async (question: string, requestId: string) => {
      const p = current.current;
      if (!p) throw new Error('This shared bot is unavailable.');
      const { id } = await p.link.send({ kind: 'direct', audienceRevision, requestId, question });
      p.id ??= id;
      p.poll();
    },
    [current, audienceRevision],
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
