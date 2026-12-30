import type { Todo } from '@/lib/api/todos';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { deleteWithUndo } from '../undo-delete/delete-with-undo';

export function deleteTask({ id, title, project_id }: Pick<Todo, 'id' | 'title' | 'project_id'>): void {
  deleteWithUndo({
    kind: 'task',
    worker: getActiveDaemon().id,
    scope: project_id,
    key: id,
    title,
    verb: 'Deleted',
  });
}
