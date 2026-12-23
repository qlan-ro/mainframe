import type { Todo } from '@/lib/api/todos';
import { requestConfirm } from '@/lib/confirm-bridge';

export function confirmDeleteTask({ title, number }: Pick<Todo, 'title' | 'number'>): Promise<boolean> {
  return requestConfirm({
    title: `Delete “${title}”?`,
    body: `This removes task #${number}. You can’t undo it.`,
    confirmLabel: 'Delete task',
    destructive: true,
    testid: 'tasks-delete-confirm',
  });
}
