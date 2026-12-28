import { it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TaskEditModal } from '../TaskEditModal';
import * as todosApi from '@/lib/api/todos';

vi.mock('@/lib/api/todos', () => ({
  listTodos: vi.fn().mockResolvedValue([]),
  createTodo: vi.fn(),
  updateTodo: vi.fn(async (_port: number, id: string, input: object) => ({ id, ...input })),
  listAttachments: vi.fn().mockResolvedValue([]),
}));

it('saves what was edited after the reply to the first try was lost', async () => {
  const onClose = vi.fn();
  render(<TaskEditModal port={31415} projectId="proj-1" todo={null} allTodos={[]} allLabels={[]} onClose={onClose} />);
  const fill = (field: string, value: string) =>
    fireEvent.change(screen.getByTestId(`tasks-edit-${field}`), { target: { value } });
  let first = {} as todosApi.Todo;
  vi.mocked(todosApi.createTodo)
    .mockImplementationOnce(async (_port, input) => {
      first = { ...input, id: 'first' } as todosApi.Todo;
      throw new Error('offline');
    })
    .mockImplementationOnce(async () => first);
  fill('title', 'Fix login');
  fill('milestone', 'v2');
  await userEvent.click(screen.getByTestId('tasks-edit-save'));
  await waitFor(() => expect(screen.getByTestId('tasks-edit-save')).toBeEnabled());
  expect(onClose).not.toHaveBeenCalled();

  fill('body', 'Only on Safari');
  fill('milestone', '');
  await userEvent.click(screen.getByTestId('tasks-edit-save'));
  await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  expect(todosApi.updateTodo).toHaveBeenCalledExactlyOnceWith(
    31415,
    'first',
    expect.objectContaining({ title: 'Fix login', body: 'Only on Safari', milestone: '' }),
  );
});
