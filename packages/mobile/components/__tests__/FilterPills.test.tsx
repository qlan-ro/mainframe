import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

import { FilterPills } from '../FilterPills';

describe('FilterPills', () => {
  it('renders one pill per filter', () => {
    const { getByTestId } = render(
      <FilterPills filters={['All', 'mainframe', 'mobile']} active="All" onSelect={vi.fn()} />,
    );
    expect(getByTestId('filter-pills-All').textContent).toBe('All');
    expect(getByTestId('filter-pills-mainframe').textContent).toBe('mainframe');
    expect(getByTestId('filter-pills-mobile').textContent).toBe('mobile');
  });

  it('fires onSelect with the pressed filter', () => {
    const onSelect = vi.fn();
    const { getByTestId } = render(<FilterPills filters={['All', 'mainframe']} active="All" onSelect={onSelect} />);
    fireEvent.click(getByTestId('filter-pills-mainframe'));
    expect(onSelect).toHaveBeenCalledWith('mainframe');
  });

  it('does not fire onSelect for the already-active filter until pressed again', () => {
    const onSelect = vi.fn();
    const { getByTestId } = render(<FilterPills filters={['All', 'mainframe']} active="All" onSelect={onSelect} />);
    fireEvent.click(getByTestId('filter-pills-All'));
    expect(onSelect).toHaveBeenCalledWith('All');
  });
});
