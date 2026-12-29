/** The GitHub issue of each task that has one, by the task's id. */
import { useEffect, useState } from 'react';
import { listPairs, type Pair } from '@/lib/api/todos-github';
import { projectTodosKey } from '@/features/tasks/use-todos-store';

export type TaskIssues = Readonly<Record<string, Pair>>;

const NONE: TaskIssues = {};

export function useTaskIssues(port: number, projectId: string): TaskIssues {
  const key = projectTodosKey(projectId);
  const [read, setRead] = useState<{ key: string; issues: TaskIssues }>();
  useEffect(() => {
    let stale = false;
    listPairs(port, projectId).then(
      (pairs) => {
        const live = pairs.filter((pair) => pair.pairState !== 'remotely-unlinked');
        if (!stale) setRead({ key, issues: Object.fromEntries(live.map((pair) => [pair.todoId, pair])) });
      },
      (error: unknown) => console.warn('[new-session] the GitHub issues of the tasks could not be read', error),
    );
    return () => {
      stale = true;
    };
  }, [port, projectId, key]);
  return read?.key === key ? read.issues : NONE;
}
