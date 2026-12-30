import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TooltipProvider } from '@/components/ui/tooltip';
import { TasksFilterBar } from '../TasksFilterBar';
import { NO_FILTERS, type TodoFilters, type TodoSort } from '../todos-filters';

const PROJECTS = [
  { value: 'proj-1', label: 'field_notes', count: 2 },
  { value: 'proj-2', label: 'Waymark', count: 0 },
];

function renderBar(filters: TodoFilters = NO_FILTERS, sort?: TodoSort, projects = PROJECTS) {
  const onChange = vi.fn();
  const onSortChange = vi.fn();
  render(
    <TooltipProvider>
      <TasksFilterBar
        filters={filters}
        onChange={onChange}
        sort={sort ?? { key: 'number', dir: 'desc' }}
        onSortChange={onSortChange}
        projects={projects}
      />
    </TooltipProvider>,
  );
  return { onChange, onSortChange };
}

it('names projects as they are written and adds the picked one to the filter', async () => {
  const { onChange } = renderBar();
  expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Project' }));
  await userEvent.click(screen.getByRole('menuitemcheckbox', { name: /field_notes/ }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ search: '', projects: ['proj-1'] });
});

it('counts the projects it narrows to, and Clear resets the search with them', async () => {
  const { onChange } = renderBar({ projects: ['proj-1', 'proj-2'], search: 'fix' });
  expect(screen.getByRole('button', { name: 'Project: field_notes, Waymark' })).toHaveTextContent('Project2');
  await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenCalledExactlyOnceWith(NO_FILTERS);
});

it('offers no project filter when there is only one', () => {
  renderBar(NO_FILTERS, undefined, PROJECTS.slice(0, 1));
  expect(screen.queryByTestId('tasks-filter-project')).toBeNull();
});

it('names each order of the tasks in words, and picks one in a click', async () => {
  const { onSortChange } = renderBar(NO_FILTERS, { key: 'number', dir: 'desc' });
  const menu = screen.getByRole('combobox', { name: 'Sort order' });
  expect(menu).toHaveTextContent('Newest first');
  await userEvent.click(menu);
  expect(screen.getAllByRole('option').map((order) => order.textContent)).toEqual([
    'Newest first',
    'Oldest first',
    'Recently updated',
    'Most urgent first',
    'By type',
  ]);
  await userEvent.click(screen.getByRole('option', { name: 'Most urgent first' }));
  expect(onSortChange).toHaveBeenCalledExactlyOnceWith({ key: 'priority', dir: 'asc' });
});
