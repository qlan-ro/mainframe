import { daemonWs } from '@/lib/daemon/ws-client';
import { selectProjectTodos, useTodosStore } from './use-todos-store';

/**
 * Reads a project's tasks again when a chat's first message, sent from any client, has moved one of them to In
 * progress. Mount once per daemon port.
 */
export function installTaskStartSubscriber(port: number): () => void {
  // Once per chat: the user can move the task back to Open, and every later update of the chat still says it started.
  const known = new Set<string>();
  return daemonWs.onEvent((event) => {
    if (event.type !== 'chat.updated') return;
    const { id, projectId, taskKey, taskStartedAt } = event.chat;
    if (!taskStartedAt || !taskKey?.startsWith('todo:') || known.has(id)) return;
    known.add(id);
    const { todos, loading } = selectProjectTodos(projectId)(useTodosStore.getState());
    const stale = todos.some((todo) => `todo:${todo.id}` === taskKey && todo.status === 'open');
    if (loading || stale) void useTodosStore.getState().load(port, projectId);
  });
}
