import { useEffect } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { CloudIssue } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useSharedWork } from '../cloud/workspace';
import { issueAssignee } from '../projects/page/project-tasks';
import { useSharedLibraries } from '../projects/page/shared-library';
import { useMergedTodos, useTodosStore } from '../tasks/use-todos-store';
import { useKnownDaemonPort } from '../sessions/runtime/daemon-port-context';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import type { TodayItem } from './my-work-storage';

export interface TodayMatch {
  item: TodayItem;
  title: string;
  status: CloudIssue['status'];
  /** Whose task it is, and in which project: two tasks can have the same title. */
  owner: string;
  project: string;
}

const LIMIT = 5;

/** Reads the tasks of these projects while the person searches, and those Today already refers to. */
function useLoadedTodos(projectIds: string[], items: TodayItem[], searching: boolean) {
  const port = useKnownDaemonPort();
  const scope = JSON.stringify(projectIds);
  const referenced = JSON.stringify([
    ...new Set(
      items.flatMap((i) =>
        i.kind === 'personal' && i.todoId && i.projectId && projectIds.includes(i.projectId) ? [i.projectId] : [],
      ),
    ),
  ]);
  useEffect(() => {
    if (port === null || inProjectWorkspace()) return;
    for (const id of JSON.parse(searching ? scope : referenced) as string[])
      void useTodosStore.getState().load(port, id);
  }, [port, scope, searching, referenced]);
  return useMergedTodos(projectIds).todos;
}

function useSharedMatches(matches: (title: string, status: string, id: string) => boolean): TodayMatch[] {
  const work = useSharedWork();
  const { libraries } = useSharedLibraries();
  const { projects = [], issues = [] } = work?.snapshot ?? {};
  return issues
    .filter((i) => matches(i.title, i.status, i.id))
    .map((issue) => {
      const project = projects.find((p) => p.id === issue.projectId);
      const members = libraries.find((l) => l.project.id === issue.projectId)?.members ?? [];
      const assignee = project ? issueAssignee(project, members, issue) : '';
      return {
        item: { kind: 'assignment', id: issue.id, done: false },
        title: issue.title,
        status: issue.status,
        owner: assignee === 'You' ? 'Assigned to you' : assignee,
        project: project?.name ?? '',
      };
    });
}

/** Open tasks that match the text and aren't on Today yet, the team's first. */
export function useTodayMatches(query: string, projects: readonly Project[], items: TodayItem[]): TodayMatch[] {
  const search = query.trim().toLowerCase();
  const searching = search.length > 1;
  const todos = useLoadedTodos(
    projects.map((p) => p.id),
    items,
    searching,
  );
  const matches = (title: string, status: string, id: string) =>
    searching && status !== 'done' && title.toLowerCase().includes(search) && !items.some((i) => i.id === id);
  const shared = useSharedMatches(matches);
  const own = todos
    .filter((t) => matches(t.title, t.status, t.id))
    .map(({ id, title, status, project_id: projectId }): TodayMatch => ({
      item: { kind: 'personal', id, todoId: id, projectId, title, done: false },
      title,
      status,
      owner: 'Only you',
      project: projects.find((p) => p.id === projectId)?.name ?? '',
    }));
  return [...shared, ...own].slice(0, LIMIT);
}
