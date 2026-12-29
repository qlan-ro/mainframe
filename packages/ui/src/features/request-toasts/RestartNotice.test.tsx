import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Toaster } from '@/components/ui/sonner';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { rowItem } from '../sessions/__tests__/session-rows-fixture';
import { RestartNotice } from './RestartNotice';

const continueChat = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api/chats', () => ({ continueChat }));

const cut = (id: string, at: number) => ({
  ...rowItem(id, { stoppedBy: { by: 'restart', at } }),
  title: `Session ${id}`,
});
const app = (items: SessionItem[]) => (
  <>
    <Toaster />
    <RestartNotice port={1} items={items} />
  </>
);

beforeEach(() => {
  localStorage.clear();
  continueChat.mockReset().mockResolvedValue(undefined);
});

it('lists every session a restart cut off and continues them all with one button', async () => {
  const view = render(app([cut('a', 10), cut('b', 10), rowItem('c', {})]));
  await screen.findByText('Mainframe restarted and stopped 2 sessions');
  expect(screen.getAllByRole('listitem').filter((row) => /^Session/.test(row.textContent ?? ''))).toHaveLength(2);
  fireEvent.click(screen.getByRole('button', { name: 'Continue all' }));
  expect(continueChat.mock.calls.map(([, id]) => id)).toEqual(['a', 'b']);
  await waitFor(() => expect(screen.queryByTestId('restart-notice')).toBeNull());

  // The answered restart stays answered; the next one is told about again.
  act(() => view.rerender(app([cut('a', 10)])));
  expect(screen.queryByTestId('restart-notice')).toBeNull();
  act(() => view.rerender(app([cut('a', 20)])));
  await screen.findByRole('button', { name: 'Continue' });
});

it('keeps the restart of another computer when one is settled', async () => {
  const first = getActiveDaemon();
  const laptop = render(app([cut('a', 500)]));
  fireEvent.click(await screen.findByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByTestId('restart-notice')).toBeNull());
  laptop.unmount();
  setActiveDaemon({ ...first, id: 'studio' });
  render(app([cut('b', 400)]));
  await screen.findByText('Session b');
  setActiveDaemon(first);
});
