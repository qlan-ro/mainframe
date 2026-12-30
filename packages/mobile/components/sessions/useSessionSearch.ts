import { useMemo } from 'react';
import type { SessionFilters } from '@qlan-ro/mainframe-client-core/sessions/filter/apply-session-filters';
import type { Project } from '@qlan-ro/mainframe-types';
import { archivedSessions, searchSessions } from '../../lib/session-search';
import type { ListedSession, ListState } from '../../lib/session-list';
import { useChatsStore } from '../../store/chats';
import { useChatText } from './useChatText';
import { useWholeList } from './useSessionList';

interface Options {
  query: string;
  serverId: string;
  items: ListedSession[];
  projects: Project[];
  filters: SessionFilters;
  state: ListState;
}

/** What `query` finds in every session of the worker, whatever the list below shows. */
export function useSessionSearch({ query, serverId, items, projects, filters, state }: Options) {
  const searching = query.trim() !== '';
  const loading = useWholeList(searching, serverId);
  const chats = useChatsStore((s) => s.chats);
  const archived = useMemo(() => (searching ? archivedSessions(chats) : []), [searching, chats]);
  const ids = useMemo(
    () => [...items, ...archived].sort((a, b) => b.custom.updatedAt - a.custom.updatedAt).map(({ id }) => id),
    [items, archived],
  );
  const { said, reading, partial } = useChatText(query, ids, searching && !loading);
  const groups = useMemo(
    () => (searching ? searchSessions(items, archived, { query, projects, filters, said, state }) : []),
    [searching, items, archived, query, projects, filters, said, state],
  );
  return { groups, reading: loading || reading, partial };
}
