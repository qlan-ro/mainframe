/**
 * TasksFilterBar — search + project/type/priority/label filters + sort for Tasks.
 *
 * Composed from: search Input, FilterMenu (type/priority/labels), a Clear button,
 * and SortMenu. Props-driven; the store owns state via useTodosStore.
 */
import React from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { SortMenu } from '@/components/ui/sort-menu';
import type { Todo, TodoType, TodoPriority } from '@/lib/api/todos';
import { hasActiveFilters, NO_FILTERS, type TodoFilters, type TodoSort } from './todos-filters';
import { FilterMenu, type FilterOption } from './FilterMenu';
import { PRIORITIES, PRIORITY_NAMES, TYPES, TYPE_NAMES } from './task-names';

interface Props {
  filters: TodoFilters;
  onChange: (f: TodoFilters) => void;
  allLabels: string[];
  sort: TodoSort;
  onSortChange: (s: TodoSort) => void;
  todos: Todo[];
  /** Every project with tasks here; offered as a filter when there is a choice. */
  projects: FilterOption[];
  /** What stands before Sort at the end of the bar. */
  children?: React.ReactNode;
}

const URGENT_FIRST = [...PRIORITIES].reverse();

const ORDERS: (TodoSort & { label: string })[] = [
  { key: 'number', dir: 'desc', label: 'Newest first' },
  { key: 'number', dir: 'asc', label: 'Oldest first' },
  { key: 'updated', dir: 'desc', label: 'Recently updated' },
  { key: 'priority', dir: 'asc', label: 'Most urgent first' },
  { key: 'type', dir: 'asc', label: 'By type' },
];

function countBy<T extends string>(todos: Todo[], key: keyof Pick<Todo, 'type' | 'priority'>): Map<T, number> {
  const map = new Map<T, number>();
  for (const t of todos) {
    const val = t[key] as T;
    map.set(val, (map.get(val) ?? 0) + 1);
  }
  return map;
}

function buildTypeOptions(todos: Todo[], selected: string[]): FilterOption[] {
  const counts = countBy<TodoType>(todos, 'type');
  return TYPES.filter((t) => (counts.get(t) ?? 0) > 0 || selected.includes(t)).map((t) => ({
    value: t,
    label: TYPE_NAMES[t],
    count: counts.get(t) ?? 0,
  }));
}

function buildPriorityOptions(todos: Todo[], selected: string[]): FilterOption[] {
  const counts = countBy<TodoPriority>(todos, 'priority');
  return URGENT_FIRST.filter((p) => (counts.get(p) ?? 0) > 0 || selected.includes(p)).map((p) => ({
    value: p,
    label: PRIORITY_NAMES[p],
    count: counts.get(p) ?? 0,
  }));
}

function buildLabelOptions(todos: Todo[], allLabels: string[]): FilterOption[] {
  const counts = new Map<string, number>();
  for (const t of todos) {
    for (const l of t.labels) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  return allLabels.map((l) => ({
    value: l,
    label: l,
    count: counts.get(l) ?? 0,
  }));
}

export function TasksFilterBar(props: Props): React.ReactElement {
  const { filters, onChange, allLabels, sort, onSortChange, todos, projects, children } = props;
  const active = hasActiveFilters(filters);

  const typeOptions = buildTypeOptions(todos, filters.types);
  const priorityOptions = buildPriorityOptions(todos, filters.priorities);
  const labelOptions = buildLabelOptions(todos, allLabels);

  const handleTypeChange = (types: string[]) => onChange({ ...filters, types: types as TodoType[] });
  const handlePriorityChange = (priorities: string[]) =>
    onChange({ ...filters, priorities: priorities as TodoPriority[] });
  const handleLabelChange = (labels: string[]) => onChange({ ...filters, labels });
  const clearAll = () => onChange(NO_FILTERS);

  return (
    <div className="px-3 py-2 border-b border-border bg-background shrink-0">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        {/* Search input */}
        <div className="relative flex max-w-[230px] flex-1 basis-36 items-center">
          <Search size={12} className="absolute left-2 text-muted-foreground pointer-events-none" />
          <Input
            data-testid="tasks-filter-search"
            type="text"
            value={filters.search}
            onChange={(e) => onChange({ ...filters, search: e.target.value })}
            placeholder="Search tasks…"
            className="h-8 w-full pr-6 pl-6"
          />
          {filters.search && (
            <button
              onClick={() => onChange({ ...filters, search: '' })}
              className="absolute right-1.5 text-muted-foreground hover:text-foreground"
              data-testid="tasks-filter-clear-search"
              aria-label="Clear search"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <FilterMenu
          clear={active ? clearAll : undefined}
          groups={[
            {
              label: 'Project',
              options: projects.length > 1 ? projects : [],
              selected: filters.projects,
              onChange: (chosen) => onChange({ ...filters, projects: chosen }),
            },
            { label: 'Type', options: typeOptions, selected: filters.types, onChange: handleTypeChange },
            {
              label: 'Priority',
              options: priorityOptions,
              selected: filters.priorities,
              onChange: handlePriorityChange,
            },
            { label: 'Label', options: labelOptions, selected: filters.labels, onChange: handleLabelChange },
          ]}
        />
        {/* Clear button */}
        {active && (
          <Button
            variant="ghost"
            size="sm"
            data-testid="tasks-filter-clear"
            className="text-accent-ink"
            onClick={clearAll}
          >
            <X />
            Clear
          </Button>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-3">
          {children}
          <SortMenu sort={sort} options={ORDERS} onChange={onSortChange} testId="tasks-sort" />
        </div>
      </div>
    </div>
  );
}
