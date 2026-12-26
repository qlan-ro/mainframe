import { describe, it, expect, vi } from 'vitest';
import { within, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TasksFilterBar } from '../TasksFilterBar';
import type { Todo } from '@/lib/api/todos';
import type { TodoFilters, TodoSort } from '../todos-filters';

const EMPTY: TodoFilters = { types: [], priorities: [], labels: [], projects: [], search: '' };
const PROJECTS = [
  { value: 'proj-1', label: 'field_notes', count: 2 },
  { value: 'proj-2', label: 'Waymark', count: 0 },
];

function makeTodo(id: string, overrides: Partial<Todo>): Todo {
  return {
    id,
    number: 1,
    project_id: 'proj-1',
    title: 'Some task',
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
    ...overrides,
  };
}

const TODOS = [
  makeTodo('t1', { type: 'bug', priority: 'high', labels: ['auth'] }),
  makeTodo('t2', { type: 'feature', priority: 'low', labels: ['ui'] }),
];

function renderBar(filters: TodoFilters = EMPTY, allLabels: string[] = [], sort?: TodoSort, projects = PROJECTS) {
  const onChange = vi.fn();
  const onSortChange = vi.fn();
  render(
    <TasksFilterBar
      filters={filters}
      onChange={onChange}
      allLabels={allLabels}
      sort={sort ?? { key: 'number', dir: 'desc' }}
      onSortChange={onSortChange}
      todos={TODOS}
      projects={projects}
    />,
  );
  return { onChange, onSortChange };
}

describe('TasksFilterBar — filters', () => {
  it('names types and priorities as the rest of Tasks does', async () => {
    renderBar({ ...EMPTY, types: ['question'] });
    await userEvent.click(screen.getByTestId('tasks-filter'));
    expect(screen.queryByRole('menuitemcheckbox')).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: /Type/ }));
    expect(
      within(screen.getByTestId('tasks-filter-options-type'))
        .getAllByRole('menuitemcheckbox')
        .map((row) => row.textContent),
    ).toEqual(['Bug1', 'Feature1', 'Question']);
  });

  it('shows no Clear, no count pill and no Label menu when nothing is filtered and no labels exist', async () => {
    renderBar();
    await userEvent.click(screen.getByTestId('tasks-filter'));
    expect(screen.queryByTestId('tasks-filter-clear')).toBeNull();
    expect(screen.queryByTestId('tasks-filter-type-count')).toBeNull();
    expect(screen.queryByTestId('tasks-filter-label')).toBeNull();
  });

  it('shows Clear for a type-only filter and the Label menu once labels exist', async () => {
    renderBar({ ...EMPTY, types: ['bug'] }, ['auth', 'ui']);
    await userEvent.click(screen.getByTestId('tasks-filter'));
    expect(screen.getByTestId('tasks-filter-clear')).toBeTruthy();
    expect(screen.getByTestId('tasks-filter-label')).toBeTruthy();
  });

  it('Clear resets every filter family, not just the visible ones', async () => {
    const { onChange } = renderBar({
      types: ['bug'],
      priorities: ['high'],
      labels: ['auth'],
      projects: ['proj-1'],
      search: 'fix',
    });
    await userEvent.click(screen.getByTestId('tasks-filter-clear'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(EMPTY);
  });
});

describe('TasksFilterBar — projects', () => {
  it('names projects as they are written and adds the picked one to the filter', async () => {
    const { onChange } = renderBar();
    await userEvent.click(screen.getByTestId('tasks-filter'));
    await userEvent.click(screen.getByRole('menuitem', { name: /Project/ }));
    await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /field_notes/ }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...EMPTY, projects: ['proj-1'] });
  });

  it('offers no project filter when there is only one', async () => {
    renderBar(EMPTY, [], undefined, PROJECTS.slice(0, 1));
    await userEvent.click(screen.getByTestId('tasks-filter'));
    expect(screen.queryByTestId('tasks-filter-project')).toBeNull();
  });
});

describe('TasksFilterBar — sort menu', () => {
  it('labels the trigger with the current key and direction', () => {
    renderBar(EMPTY, [], { key: 'priority', dir: 'asc' });
    expect(screen.getByTestId('tasks-sort-menu').textContent).toContain('Priority ↑');
  });

  it.each<[TodoSort, TodoSort['key'], TodoSort]>([
    [{ key: 'number', dir: 'desc' }, 'type', { key: 'type', dir: 'asc' }],
    [{ key: 'priority', dir: 'asc' }, 'updated', { key: 'updated', dir: 'desc' }],
    [{ key: 'priority', dir: 'asc' }, 'priority', { key: 'priority', dir: 'desc' }],
    [{ key: 'number', dir: 'desc' }, 'number', { key: 'number', dir: 'asc' }],
  ])('from %o, picking %s emits a new key default or toggles the active one', async (sort, key, expected) => {
    const { onSortChange } = renderBar(EMPTY, [], sort);
    await userEvent.click(screen.getByTestId('tasks-sort-menu'));
    await userEvent.click(screen.getByTestId(`tasks-sort-option-${key}`));
    expect(onSortChange).toHaveBeenCalledExactlyOnceWith(expected);
  });
});
