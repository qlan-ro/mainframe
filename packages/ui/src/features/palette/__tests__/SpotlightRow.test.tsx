import { expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { Command, CommandList } from '@/components/ui/command';
import { rowItem } from '@/features/sessions/__tests__/session-rows-fixture';
import { useUnreadStore } from '@/store/unread-store';
import { SpotlightRowView } from '../SpotlightRow';

it('marks an unread session as the sidebar does', () => {
  render(
    <Command>
      <CommandList>
        <SpotlightRowView
          row={{
            type: 'session',
            id: 'c2',
            testid: 'row',
            title: 'Fix the editor',
            custom: rowItem('c2').custom,
            run: () => {},
          }}
          onSelect={() => {}}
        />
      </CommandList>
    </Command>,
  );
  const state = () => screen.getByTestId('sessions-row-status');
  expect(state()).toHaveAttribute('data-status', 'idle');
  act(() => useUnreadStore.setState({ unread: new Set(['c2']) }));
  expect(state()).toHaveTextContent('Unread');
  act(() => useUnreadStore.setState({ unread: new Set() }));
  expect(state()).toHaveAttribute('data-status', 'idle');
});
