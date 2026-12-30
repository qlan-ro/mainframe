import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ConfirmDialogHost } from '@/components/overlays/ConfirmDialogHost';
import { TooltipProvider } from '@/components/ui/tooltip';
import { updateTodo, type Todo } from '@/lib/api/todos';
import { TaskPage } from '../TaskPage';
import { useTodosStore } from '../use-todos-store';
import { useTasksModal } from '../use-tasks-modal';

const openSessionPlace = vi.hoisted(() => vi.fn());
vi.mock('@/features/sessions/open-session-place', () => ({ openSessionPlace }));
vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([{ number: 2, id: 'source', title: 'Collect seeds', status: 'done' }]),
  listAttachments: vi.fn().mockResolvedValue([{ id: 'img', filename: 'plant.png', mimeType: 'image/png' }]),
  getAttachment: vi.fn().mockResolvedValue({ data: 'YWJj' }),
  updateTodo: vi.fn().mockResolvedValue(undefined),
  deleteTodo: vi.fn().mockResolvedValue(undefined),
}));

const todo: Todo = {
  id: 'garden',
  number: 3,
  project_id: 'plot',
  title: 'Plant flowers',
  body: '**Water daily**',
  status: 'open',
  priority: 'medium',
  type: 'feature',
  labels: ['spring'],
  dependencies: [2],
  assignees: [],
  created_at: '2026-01-01',
  updated_at: '2026-03-01',
  order_index: 0,
};

async function readTask(task = todo) {
  await useTodosStore.getState().load(31543, 'plot');
  const close = vi.fn();
  render(
    <TooltipProvider>
      <TaskPage port={31543} todo={task} close={close} start={vi.fn()} edit={vi.fn()} />
      <ConfirmDialogHost />
    </TooltipProvider>,
  );
  return close;
}

it('shows labels and read-only images and opens the dependency in the same project', async () => {
  await readTask();
  expect(screen.getByText('spring')).toBeVisible();
  expect(await screen.findByRole('button', { name: 'View plant.png' })).toBeVisible();
  expect(screen.queryByRole('button', { name: /Remove|Add image/ })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: /Collect seeds/ }));
  expect(useTasksModal.getState().edit).toEqual({ projectId: 'plot', todoId: 'source' });
});

it('asks before deleting from the reading view', async () => {
  const close = await readTask();
  await userEvent.click(screen.getByRole('button', { name: 'Delete task' }));
  expect(close).not.toHaveBeenCalled();
  await userEvent.click(await screen.findByTestId('tasks-delete-confirm-confirm'));
  expect(close).toHaveBeenCalledOnce();
});

it.each([
  ['Open', 'open'],
  ['Done', 'done'],
])('clears a close reason immediately when choosing %s', async (name, status) => {
  await readTask({ ...todo, status: 'done', resolution: 'invalid' });
  const field = screen.getByRole('combobox', { name: 'Status' });
  expect(field).toHaveTextContent('Invalid');
  await userEvent.click(field);
  await userEvent.click(screen.getByRole('option', { name }));
  expect(updateTodo).toHaveBeenLastCalledWith(31543, 'garden', { status, resolution: null });
});

it('says which session the task came from and goes back to that message', async () => {
  const body = 'All of it.\n\nFrom [Refunds \\[late\\]](mainframe://sessions/chat-2?message=a1)';
  const close = await readTask({ ...todo, body });
  expect(screen.getByRole('dialog')).toHaveTextContent('All of it.');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  await userEvent.click(screen.getByRole('link', { name: 'Refunds [late]' }));
  expect(close).toHaveBeenCalledOnce();
  expect(openSessionPlace).toHaveBeenCalledWith(
    expect.objectContaining({ chatId: 'chat-2', messageId: 'a1', words: 'All of it.' }),
  );
});
