/** What a session shows of the project's bots: the questions its person asked them, and their answers. */
import { useMemo, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { useBotDirectory } from '../bot-directory';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { BotExchange } from './BotExchange';
import { consultKey, type ConsultRow } from './ConsultReceipt';
import { inOrder, useExchangeAnchors } from './exchange-anchors';

export function Unavailable({ failed, workers, retry }: { failed: boolean; workers: string[]; retry: () => void }) {
  return (
    <>
      {failed && (
        <Button data-testid="consult-reload" variant="ghost" size="sm" onClick={retry}>
          Couldn’t load bot answers. Try again
        </Button>
      )}
      {workers.length > 0 && (
        <Button data-testid="remote-consult-reload" variant="ghost" size="sm" onClick={retry}>
          Answers on {workers.join(', ')} are unavailable. Try again
        </Button>
      )}
    </>
  );
}

/** The project's bots, and whether the session is its coordinator's. */
export function useBots({ projectId, chatId }: HomeRef) {
  const { data } = useBotDirectory(projectId || undefined);
  return useMemo(() => {
    const all = data?.bots ?? [];
    const coordinator = all.find((b) => b.coordinator);
    const own = all.filter((b) => !b.coordinator && !b.removedAt && b.chatId !== chatId);
    return { all, own, coordinator, isHome: !!coordinator && coordinator.chatId === chatId };
  }, [data, chatId]);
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
