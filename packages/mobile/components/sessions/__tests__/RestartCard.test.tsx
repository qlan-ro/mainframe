import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import { expect, it, vi } from 'vitest';

const continueChat = vi.hoisted(() => vi.fn());
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));
vi.mock('../../../lib/api', () => ({ continueChat }));

import { useChatsStore } from '../../../store/chats';
import { useServersStore } from '../../../store/servers';
import { RestartCard } from '../RestartCard';

const cut = (id: string, at: number) =>
  ({ id, title: `Session ${id}`, status: 'active', stoppedBy: { by: 'restart', at } }) as Chat;

it('continues every session a restart cut off, then waits for the next restart', async () => {
  continueChat.mockResolvedValue(undefined);
  useChatsStore.setState({ chats: [cut('a', 10), cut('b', 10)] });
  render(<RestartCard />);
  expect(screen.getByTestId('restart-card').textContent).toContain('stopped 2 sessions');
  fireEvent.click(screen.getByTestId('restart-card-continue'));
  expect(continueChat.mock.calls).toEqual([['a'], ['b']]);
  await waitFor(() => expect(screen.queryByTestId('restart-card')).toBeNull());
  act(() => useChatsStore.setState({ chats: [cut('a', 20)] }));
  expect(screen.getByTestId('restart-card').textContent).toContain('Session a');
});

it('keeps the restart of another computer when one is settled', () => {
  useServersStore.setState({ activeId: 'laptop' });
  useChatsStore.setState({ chats: [cut('a', 500)] });
  render(<RestartCard />);
  fireEvent.click(screen.getByTestId('restart-card-close'));
  expect(screen.queryByTestId('restart-card')).toBeNull();
  act(() => {
    useServersStore.setState({ activeId: 'studio' });
    useChatsStore.setState({ chats: [cut('b', 400)] });
  });
  expect(screen.getByTestId('restart-card').textContent).toContain('Session b');
});
