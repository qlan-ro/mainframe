import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import type { Todo } from '@/lib/api/todos';
import { TaskSidebarRow } from '../TaskSidebarRow';

function todo(over: Partial<Todo> = {}): Todo {
  return {
    id: 'todo-1',
    number: 7,
    project_id: 'proj-1',
    title: 'Fix the rail',
    body: '',
    status: 'open',
    type: 'feature',
    priority: 'medium',
    labels: [],
    assignees: [],
    milestone: null,
    dependencies: [],
    order_index: 0,
    created_at: '',
    updated_at: '',
    ...over,
  };
}

const handlers = { onCycle: vi.fn(), onEdit: vi.fn(), onStart: vi.fn() };

function renderRow(t: Todo) {
  render(
    <TooltipProvider>
      <TaskSidebarRow todo={t} {...handlers} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  Object.values(handlers).forEach((fn) => fn.mockReset());
});

describe('TaskSidebarRow', () => {
  it('shows #n and the title, and opens edit on Enter and Space', () => {
    renderRow(todo());
    const row = screen.getByTestId('tasks-sidebar-row-7');
    expect(row).toHaveTextContent('#7');
    expect(row).toHaveTextContent('Fix the rail');
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(handlers.onEdit).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['cycle', 'open', 'onCycle', 'onEdit'],
    ['start', 'in_progress', 'onStart', 'onEdit'],
    ['edit', 'done', 'onEdit', 'onCycle'],
  ] as const)('the %s button on a %s task calls only %s', (button, status, called, notCalled) => {
    const t = todo({ status });
    renderRow(t);
    fireEvent.click(screen.getByTestId(`tasks-sidebar-${button}-7`));
    expect(handlers[called]).toHaveBeenCalledWith(t);
    expect(handlers[notCalled]).not.toHaveBeenCalled();
  });

  it('leaves Enter on a button to that button', async () => {
    renderRow(todo());
    screen.getByRole('button', { name: 'Start session' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(handlers.onStart).toHaveBeenCalledOnce();
    expect(handlers.onEdit).not.toHaveBeenCalled();
  });

  it('strikes through a done task and offers no Start', () => {
    renderRow(todo({ status: 'done' }));
    expect(screen.getByText('Fix the rail').className).toContain('line-through');
    expect(screen.queryByTestId('tasks-sidebar-start-7')).toBeNull();
  });
});
