import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Scope } from './audience';
import { botOrigin } from './endpoint';
import { connectBot, type BotLink } from './gateway';
import { errorText, type BotDecision } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

import { poller, LOST, type Poller, type SessionState } from '@qlan-ro/mainframe-client-core/api/shared-bot-poller';
export type { SessionState };

export function useBotSession(scope: Scope, bot: SharedBot, sessionId: string | undefined) {
  const mine = scope.project.membershipId;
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
    const link = connectBot(createCloudBotsApi(scope.account.transport, scope.project.id), bot.id, origin.url);
    const p = poller(link, mine, sessionId, setState);
    current.current = p.state;
    p.state.poll();
    return () => {
      p.stop();
      current.current = undefined;
      setState({ status: 'loading' });
    };
  }, [scope.account, scope.project.id, mine, bot.id, sessionId, origin.url]);

  const send = useCallback(
    async (question: string, requestId: string) => {
      const p = current.current;
      if (!p) throw new Error('This shared bot is unavailable.');
      const { id } = await p.link.send({ kind: 'direct', audienceRevision: bot.audienceRevision, requestId, question });
      p.id ??= id;
      p.poll();
    },
    [bot.audienceRevision],
  );

  const act = useCallback(async (run: (link: BotLink, id: string) => Promise<void>) => {
    const p = current.current;
    if (!p?.id) throw new Error('This shared bot is unavailable.');
    try {
      await run(p.link, p.id);
    } finally {
      p.poll();
    }
  }, []);
  const review = useCallback(async (permissionId: string) => {
    const p = current.current;
    if (!p?.id) throw new Error('This shared bot is unavailable.');
    return p.link.review(p.id, permissionId);
  }, []);
  const stop = useCallback(() => act((link, id) => link.stop(id)), [act]);
  const decide = useCallback(
    (permissionId: string, decision: BotDecision) => act((link, id) => link.decide(id, permissionId, decision)),
    [act],
  );

  return {
    state: origin.error ? ({ status: 'lost', message: origin.error } as const) : state,
    send,
    stop,
    decide,
    review,
  };
}
