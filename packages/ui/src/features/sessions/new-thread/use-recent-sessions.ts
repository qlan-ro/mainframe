/**
 * The project's most recent sessions for a new session's empty state (K11),
 * off the same live list the sidebar shows.
 */
import { useMemo } from 'react';
import { useAuiState } from '@assistant-ui/react';
import { useStableList } from '@/lib/use-stable-list';
import { useSessionListLoadState } from '../runtime/list-load-state';
import { useThreadItems } from '../runtime/use-thread-items';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { useDirectoryEntries } from '../../projects/bot-directory';
import { useListedSessions } from '../../projects/consults/consult-chats';

const SHOWN = 3;

/** A bot's own chat is not a session to continue. */
function useBotChats(): ReadonlySet<string> {
  const directories = useDirectoryEntries();
  return useMemo(() => {
    const bots = [...directories.values()].flatMap(({ data }) => [...(data?.bots ?? []), ...(data?.removed ?? [])]);
    return new Set(bots.flatMap(({ chatId }) => chatId ?? []));
  }, [directories]);
}

function recentSessions(items: readonly SessionItem[], projectId: string, bots: ReadonlySet<string>): SessionItem[] {
  return items
    .filter(({ id, remoteId, custom }) => custom.projectId === projectId && !custom.moved && !bots.has(remoteId ?? id))
    .sort((a, b) => b.custom.updatedAt - a.custom.updatedAt)
    .slice(0, SHOWN);
}

export interface RecentSessions {
  sessions: readonly SessionItem[];
  /** Only with nothing to show: a list that failed to refresh still shows what it has. */
  state: 'ready' | 'loading' | 'failed';
}

export function useRecentSessions(projectId: string | null): RecentSessions {
  const listed = useListedSessions(useThreadItems());
  const bots = useBotChats();
  const loading = useAuiState((s) => s.threads.isLoading);
  const { loaded, failed } = useSessionListLoadState();
  const sessions = useStableList(
    useMemo(() => {
      if (projectId == null) return [];
      return recentSessions(listed, projectId, bots);
    }, [listed, projectId, bots]),
  );
  if (sessions.length > 0) return { sessions, state: 'ready' };
  return { sessions, state: loading && !loaded ? 'loading' : failed ? 'failed' : 'ready' };
}
