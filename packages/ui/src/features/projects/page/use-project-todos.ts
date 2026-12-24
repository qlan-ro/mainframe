import { useCallback, useEffect, useState } from 'react';
import { inProjectWorkspace } from '@/lib/daemon/workspace';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { projectTodosKey, selectProjectTodos, useTodosStore } from '../../tasks/use-todos-store';

/** This person's own tasks in a project. A shared project's worker keeps none. */
export function useProjectTodos(projectId: string) {
  const port = useDaemonPort();
  const keepsNone = inProjectWorkspace();
  const load = useTodosStore((s) => s.load);
  const { todos, error } = useTodosStore(selectProjectTodos(projectId));
  const key = projectTodosKey(projectId);
  // The store cannot tell an empty list from one not loaded yet.
  const [answered, setAnswered] = useState<string>();
  const reload = useCallback(() => {
    if (!keepsNone) void load(port, projectId).then(() => setAnswered(key));
  }, [keepsNone, load, port, projectId, key]);
  useEffect(reload, [reload]);
  return {
    todos: keepsNone ? [] : todos,
    loading: !keepsNone && !todos.length && error === null && answered !== key,
    failed: error !== null,
    reload,
  };
}
