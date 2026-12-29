/**
 * TasksFilterBar — search, projects and sort, after the word Tasks in the view's bar. The search takes any word of a
 * card, so there is no menu for types, priorities or labels. In a narrow window all but the search takes its own line.
 */
import React from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { InViewHeader } from '@/lib/view-header';
import { SortMenu } from '@/components/ui/sort-menu';
import { NO_FILTERS, type TodoFilters, type TodoSort } from './todos-filters';
import { ProjectFilter, type ProjectOption } from './ProjectFilter';

interface Props {
  filters: TodoFilters;
  onChange: (f: TodoFilters) => void;
  sort: TodoSort;
  onSortChange: (s: TodoSort) => void;
  /** Every project with tasks here; offered as a filter when there is a choice. */
  projects: ProjectOption[];
  /** What stands before Sort at the end of the bar. */
  children?: React.ReactNode;
}

const ORDERS: (TodoSort & { label: string })[] = [
  { key: 'number', dir: 'desc', label: 'Newest first' },
  { key: 'number', dir: 'asc', label: 'Oldest first' },
  { key: 'updated', dir: 'desc', label: 'Recently updated' },
  { key: 'priority', dir: 'asc', label: 'Most urgent first' },
  { key: 'type', dir: 'asc', label: 'By type' },
];

function TaskSearch({ value, onChange }: { value: string; onChange: (search: string) => void }) {
  return (
    <div className="relative ml-2 flex max-w-52 flex-1 basis-28 items-center">
      <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 text-muted-foreground" />
      <Input
        data-testid="tasks-filter-search"
        type="text"
        aria-label="Search tasks"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search tasks…"
        className="h-8 w-full pr-7 pl-8"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="absolute right-1.5 grid size-5 place-items-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:focus-line"
          data-testid="tasks-filter-clear-search"
          aria-label="Clear search"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}

export function TasksFilterBar(props: Props): React.ReactElement {
  const { filters, onChange, sort, onSortChange, projects, children } = props;
  return (
    <InViewHeader>
      <TaskSearch value={filters.search} onChange={(search) => onChange({ ...filters, search })} />
      <div className="flex min-w-fit flex-auto flex-wrap items-center gap-1">
        {projects.length > 1 && (
          <ProjectFilter
            options={projects}
            selected={filters.projects}
            onChange={(chosen) => onChange({ ...filters, projects: chosen })}
            onClear={() => onChange(NO_FILTERS)}
          />
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {children}
          <SortMenu sort={sort} options={ORDERS} onChange={onSortChange} testId="tasks-sort" />
        </div>
      </div>
    </InViewHeader>
  );
}
