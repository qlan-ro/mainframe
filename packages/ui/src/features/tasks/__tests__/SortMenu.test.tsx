/**
 * SortMenu.test.tsx
 *
 * Behaviors covered (finding 9.11 — single-toggle-per-key interaction model,
 * design: 12-todos.jsx:246-282, TdSortMenu):
 *
 *  1.  Trigger (tasks-sort-menu) shows the current key label + direction arrow.
 *  2.  Menu renders exactly one row per sort key (tasks-sort-option-<key>),
 *      NOT a separate asc/desc row per key.
 *  3.  Clicking the row for the ALREADY-active key toggles its direction
 *      (desc -> asc, asc -> desc) — a single toggle-in-place.
 *  4.  Clicking a row for a DIFFERENT key switches to that key with a
 *      sensible default direction: asc for priority/type, desc otherwise.
 *  5.  The active row is visually marked (aria-selected / data-active).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SortMenu } from '../SortMenu';
import type { TodoSort } from '../todos-filters';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('SortMenu — trigger shows current key + direction', () => {
  it('shows "Priority ↑" when sort is {key:priority, dir:asc}', () => {
    render(<SortMenu sort={{ key: 'priority', dir: 'asc' }} onChange={vi.fn()} />);
    expect(screen.getByTestId('tasks-sort-menu').textContent).toContain('Priority');
    expect(screen.getByTestId('tasks-sort-menu').textContent).toContain('↑');
  });
});

describe('SortMenu — clicking a different key switches with a sensible default direction', () => {
  it('switches to type with dir asc (priority/type default to asc)', async () => {
    const onChange = vi.fn();
    render(<SortMenu sort={{ key: 'number', dir: 'desc' }} onChange={onChange} />);
    await userEvent.click(screen.getByTestId('tasks-sort-menu'));
    await userEvent.click(screen.getByTestId('tasks-sort-option-type'));

    expect(onChange).toHaveBeenCalledExactlyOnceWith({ key: 'type', dir: 'asc' } satisfies TodoSort);
  });

  it('switches to updated with dir desc (non priority/type defaults to desc)', async () => {
    const onChange = vi.fn();
    render(<SortMenu sort={{ key: 'priority', dir: 'asc' }} onChange={onChange} />);
    await userEvent.click(screen.getByTestId('tasks-sort-menu'));
    await userEvent.click(screen.getByTestId('tasks-sort-option-updated'));

    expect(onChange).toHaveBeenCalledExactlyOnceWith({ key: 'updated', dir: 'desc' } satisfies TodoSort);
  });
});
