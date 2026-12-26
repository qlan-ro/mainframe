import { expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Todo } from '@/lib/api/todos';
import { TaskCard } from '../TaskCard';

const TODO: Todo = {
  id: 'todo-a',
  number: 1,
  project_id: 'proj-1',
  title: 'Water the ferns',
  body: '',
  status: 'open',
  type: 'bug',
  priority: 'medium',
  labels: [],
  assignees: [],
  milestone: null,
  dependencies: [],
  order_index: 0,
  created_at: '2026-06-01T00:00:00.000Z',
  updated_at: '2026-06-01T00:00:00.000Z',
};

it('takes focus and opens with Enter, and leaves each button its own Enter', async () => {
  const [onEdit, onDelete, onStartSession] = [vi.fn(), vi.fn(), vi.fn()];
  render(
    <TooltipProvider>
      <TaskCard todo={TODO} onEdit={onEdit} onDelete={onDelete} onStartSession={onStartSession} />
    </TooltipProvider>,
  );
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByTestId('tasks-card-1')).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onEdit).toHaveBeenCalledExactlyOnceWith(TODO);

  await user.tab();
  expect(screen.getByRole('button', { name: 'Start session' })).toHaveFocus();
  await user.keyboard('{Enter}');
  expect(onStartSession).toHaveBeenCalledExactlyOnceWith(TODO);
  expect(onEdit).toHaveBeenCalledOnce();
});

it('shows why a task closed instead of its priority and keeps its type', () => {
  const closed: Todo = { ...TODO, status: 'done', resolution: 'wont_fix', priority: 'high' };
  render(
    <TooltipProvider>
      <TaskCard todo={closed} onEdit={vi.fn()} onDelete={vi.fn()} onStartSession={vi.fn()} />
    </TooltipProvider>,
  );
  expect(screen.getByText(/Bug.*Won’t fix/)).toBeVisible();
  expect(screen.queryByText(/High/)).toBeNull();
});
