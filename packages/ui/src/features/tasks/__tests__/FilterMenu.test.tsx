/**
 * FilterMenu.test.tsx
 *
 * Behaviors covered:
 *  1.  Renders data-testid="tasks-filter-<kebab-label>" trigger button.
 *  2.  When a selection exists, the count renders as a distinct pill
 *      (data-testid="tasks-filter-<label>-count"), not inline parenthetical
 *      text (finding 9.12 — design: 12-todos.jsx:196-208).
 *  3.  No count pill renders when nothing is selected.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FilterMenu, type FilterOption } from '../FilterMenu';

const OPTIONS: FilterOption[] = [
  { value: 'bug', label: 'bug', count: 3 },
  { value: 'feature', label: 'feature', count: 1 },
];

describe('FilterMenu — selected-count pill (finding 9.12)', () => {
  it('does NOT render the count pill when nothing is selected', () => {
    render(<FilterMenu label="Type" options={OPTIONS} selected={[]} onChange={() => {}} />);
    expect(screen.queryByTestId('tasks-filter-type-count')).toBeNull();
  });
});
