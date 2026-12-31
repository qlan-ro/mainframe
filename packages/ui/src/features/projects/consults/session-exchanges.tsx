/** What a session shows of the project's bots: the questions its person asked them, and their answers. */
import { useMemo, type ReactNode } from 'react';
import { StateRow } from '@/features/shared/StateRow';
import { useBotDirectory, useProjectlessBots } from '../bot-directory';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { BotExchange } from './BotExchange';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import { inOrder, useExchangeAnchors } from './exchange-anchors';

export function Unavailable({ failed, workers, retry }: { failed: boolean; workers: string[]; retry: () => void }) {
  return (
    <>
      {failed && (
        <StateRow
          state="failed"
          message="Couldn’t load bot answers"
          reason="The worker didn’t answer"
          onRetry={retry}
          testId="consult-reload"
        />
      )}
      {workers.length > 0 && (
        <StateRow
          state="failed"
          message={`Couldn’t load answers on ${workers.join(', ')}`}
          reason={workers.length === 1 ? 'It didn’t answer' : 'They didn’t answer'}
          onRetry={retry}
          testId="remote-consult-reload"
        />
      )}
    </>
  );
}

/** The bots the session can ask, its project's first, and whether the session is its coordinator's. */
export function useBots({ projectId, chatId }: HomeRef) {
  const { data } = useBotDirectory(projectId || undefined);
  const projectless = useProjectlessBots();
  return useMemo(() => {
    const listed = data?.bots ?? [];
    const guests = projectId ? projectless.filter((bot) => !listed.some(({ id }) => id === bot.id)) : [];
    const all = [...listed, ...guests];
    const coordinator = all.find((b) => b.coordinator);
    const own = all.filter((b) => !b.coordinator && !b.removedAt && b.chatId !== chatId);
    return { all, own, coordinator, isHome: !!coordinator && coordinator.chatId === chatId };
  }, [data, projectless, projectId, chatId]);
}

/** The session's exchanges with bots, as its transcript takes them. */
export function useExchanges(home: HomeRef, newestFirst: ConsultRow[], tail: ReactNode) {
  const anchors = useExchangeAnchors((s) => s.bySession[homeKey(home)]);
  const exchanges = inOrder(newestFirst, anchors, consultKey).map((row) => ({
    id: consultKey(row),
    messageId: row.messageId,
    node: <BotExchange consult={row} />,
  }));
  return { exchanges, tail };
}
