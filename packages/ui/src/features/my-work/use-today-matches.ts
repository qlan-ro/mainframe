import { useEffect } from 'react';
import { useSharedWork } from '../cloud/workspace';
import { useMergedTodos, useTodosStore } from '../tasks/use-todos-store';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import type { TodayItem } from './my-work-storage';

export function useTodayMatches(query: string, projects: string[], items: TodayItem[]) {
  const work = useSharedWork();
  const port = useKnownDaemonPort();
  const { todos } = useMergedTodos(projects);
  const search = query.trim().toLowerCase();
  const scope = JSON.stringify(projects);
  const searching = search.length > 1;
  const referenced = JSON.stringify([
    ...new Set(
      items.flatMap((i) =>
        i.kind === 'personal' && i.todoId && i.projectId && projects.includes(i.projectId) ? [i.projectId] : [],
      ),
    ),
  ]);
  useEffect(() => {
    if (port === null || inProjectWorkspace()) return;
    for (const id of JSON.parse(searching ? scope : referenced) as string[])
      void useTodosStore.getState().load(port, id);
  }, [port, scope, searching, referenced]);
  if (!searching) return [];
  const matches = (title: string, status: string, id: string) =>
    status !== 'done' && title.toLowerCase().includes(search) && !items.some((i) => i.id === id);
  const shared = (work?.snapshot?.issues ?? [])
    .filter((i) => matches(i.title, i.status, i.id))
    .map((i) => ({ title: i.title, item: { kind: 'assignment' as const, id: i.id, done: false } }));
  const own = todos
    .filter((t) => matches(t.title, t.status, t.id))
    .map((t) => ({
      title: t.title,
      item: { kind: 'personal' as const, id: t.id, todoId: t.id, projectId: t.project_id, title: t.title, done: false },
    }));
  return [...shared, ...own].slice(0, 5);
}
