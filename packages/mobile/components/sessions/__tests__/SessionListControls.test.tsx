import type { ReactNode } from 'react';
import { fireEvent, render } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { SessionListControls } from '../SessionListControls';

vi.mock('nativewind', () => ({ useColorScheme: () => ({ colorScheme: 'light' }) }));

vi.mock('../../ui/sheet', () => ({
  Sheet: ({ visible, children }: { visible: boolean; children: ReactNode }) => (visible ? children : null),
  SheetTitle: () => null,
}));

it('keeps project scope visible and opens status controls on demand', () => {
  const setStatus = vi.fn();
  const view = render(
    <SessionListControls
      projects={[]}
      scope={new Set()}
      items={[]}
      sort="recent"
      setSort={vi.fn()}
      status="all"
      setStatus={setStatus}
      tags={new Set()}
      setTags={vi.fn()}
      synthetic={new Set()}
      setSynthetic={vi.fn()}
      onScope={vi.fn()}
    />,
  );
  expect(view.getByText('All projects')).toBeTruthy();
  expect(view.queryByText('Needs you')).toBeNull();
  fireEvent.click(view.getByText('Filters'));
  fireEvent.click(view.getByText('Needs you'));
  expect(setStatus).toHaveBeenCalledWith('needs-you');
});
