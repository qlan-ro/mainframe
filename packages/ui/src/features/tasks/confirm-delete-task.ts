import type { Todo } from '@/lib/api/todos';
import { requestConfirm } from '@/lib/confirm-bridge';

export function confirmDeleteTask(
  { title, number }: Pick<Todo, 'title' | 'number'>,
  action: () => Promise<void>,
  anchor?: HTMLElement,
): Promise<boolean> {
  return requestConfirm({
    anchor,
    title: 'Delete task?',
    name: title,
    body: `This removes task #${number}. You can’t undo it.`,
    confirmLabel: 'Delete task',
    action,
    pendingLabel: 'Deleting…',
    destructive: true,
    testid: 'tasks-delete-confirm',
  });
}
