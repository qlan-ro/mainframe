import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { openSessionById } from '@/lib/session-nav';
import { useDirectBot } from '@/features/projects/bot-directory';
import { useMessageId } from '../view-model/message-data';
import { BotExchangeSlots } from './BotExchanges';
import { NativeSessionNavigation } from '../thread/native-session-navigation';
import { useIsNestedTranscript } from './nested-transcript-context';
import { useCoordinatorForkIndex } from './coordinator-fork-index';

type ForkLink = { id: string; title: string };
type Coordinator = { chatId: string; workerId: string; links: Map<string, ForkLink[]> };
const CoordinatorContext = createContext<Coordinator | null>(null);

export function CoordinatorForks({ chatId, children }: { chatId?: string; children: ReactNode }) {
  const native = useContext(NativeSessionNavigation);
  const nested = useIsNestedTranscript();
  const bot = useDirectBot(native || nested ? undefined : chatId);
  const sourceId = bot?.coordinator ? chatId : undefined;
  const workerId = getActiveDaemon().id;
  const replies = useCoordinatorForkIndex((state) => (sourceId ? state.workers[workerId]?.[sourceId] : undefined));
  const items = useAuiState((state) => (replies ? state.threads.threadItems : undefined));
  const value = useMemo(() => {
    if (!sourceId) return null;
    const links = new Map<string, ForkLink[]>();
    if (items && replies) {
      const byId = new Map(
        items.filter((item) => item.custom?.parentChatId === sourceId).map((item) => [item.remoteId, item]),
      );
      for (const [replyId, ids] of Object.entries(replies)) {
        const forks = ids.flatMap((id) => {
          const item = byId.get(id);
          return item ? [{ id, title: item.title ?? 'Fork' }] : [];
        });
        if (forks.length) links.set(replyId, forks);
      }
    }
    return { chatId: sourceId, workerId, links };
  }, [sourceId, workerId, replies, items]);
  return (
    <CoordinatorContext.Provider value={value}>
      <BotExchangeSlots>{children}</BotExchangeSlots>
    </CoordinatorContext.Provider>
  );
}

export function useCoordinatorForks() {
  const coordinator = useContext(CoordinatorContext);
  const nested = useIsNestedTranscript();
  return nested ? null : coordinator;
}

export function CoordinatorForkMarkers() {
  const coordinator = useCoordinatorForks();
  const replyId = useMessageId();
  const links = coordinator?.links.get(replyId);
  if (!links) return null;
  return (
    <div className="flex flex-col items-start gap-1">
      {links.map(({ id, title }) => (
        <button
          key={id}
          type="button"
          role="link"
          data-testid={`chat-coordinator-fork-link-${id}`}
          className="rounded-sm text-left text-xs break-all text-muted-foreground underline underline-offset-2 hover:text-foreground focus-visible:focus-line"
          onClick={() => openSessionById(id)}
        >
          Forked into {title}
        </button>
      ))}
    </div>
  );
}
