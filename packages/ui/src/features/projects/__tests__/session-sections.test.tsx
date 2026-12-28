import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSessionFilters } from '@/store/session-filters';
import { useUnreadStore } from '@/store/unread-store';
import { listed, show } from './project-list-harness';

vi.mock('../bot-directory', () => ({ useOpenBot: () => vi.fn(), useDirectoryEntries: () => new Map() }));

afterEach(() => {
  useSessionFilters.setState(useSessionFilters.getInitialState());
  useUnreadStore.setState({ unread: new Set() });
});

it('lists folded projects together by urgency or by local day, keeping the project marks', async () => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  useUnreadStore.setState({ unread: new Set(['gamma']) });
  await show({
    chats: {
      alpha: { projectId: 'web' },
      beta: { projectId: 'api', displayStatus: 'working' },
      gamma: { projectId: 'web' },
      delta: { projectId: 'api', hasPending: true, updatedAt: yesterday.getTime() },
    },
  });
  act(() => useSessionFilters.getState().setGroupBy('status'));
  await waitFor(() => expect(listed()).toEqual(['delta', 'gamma', 'beta', 'alpha']));
  expect(screen.getAllByRole('img', { name: 'Api' })).toHaveLength(2);
  act(() => useSessionFilters.getState().setGroupBy('day'));
  await waitFor(() => expect(listed()).toEqual(['alpha', 'beta', 'gamma', 'delta']));
  expect(screen.getByText('Yesterday')).toBeVisible();
});
