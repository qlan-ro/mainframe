import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Command } from '@/components/ui/command';
import { SpotlightRowView } from '../SpotlightRow';
import type { SpotlightRow } from '@/features/palette/use-spotlight-results';

const cmdRow: SpotlightRow = {
  type: 'command',
  id: 'review',
  testid: 'search-palette-command-row-review',
  title: 'Review changes…',
  hint: '⌘⇧R',
  run: vi.fn(),
};

/** CommandItem needs the cmdk root's context. */
function renderRow(row: SpotlightRow, onSelect: (row: SpotlightRow) => void = () => {}) {
  return render(
    <Command shouldFilter={false}>
      <SpotlightRowView row={row} onSelect={onSelect} />
    </Command>,
  );
}

describe('SpotlightRowView', () => {
  it('renders the testid, title and the shortcut hint', () => {
    renderRow(cmdRow);
    const el = screen.getByTestId('search-palette-command-row-review');
    expect(el).toBeTruthy();
    expect(screen.getByText('Review changes…')).toBeTruthy();
    expect(screen.getByText('⌘⇧R')).toBeTruthy();
  });

  it('renders a status badge for change rows', () => {
    const chg: SpotlightRow = {
      type: 'change',
      id: 'src/a.ts',
      testid: 'search-palette-change-row-src/a.ts',
      title: 'a.ts',
      sub: 'src',
      status: 'M',
      run: vi.fn(),
    };
    renderRow(chg);
    expect(screen.getByText('M')).toBeTruthy();
  });
});
