import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import { UpdateButton } from './UpdateButton';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  useAppUpdate.setState({ status: { state: 'not-available' } });
  useWorkerSessions.setState({ workers: {} });
});
const menu = () => fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
function sessions(working: boolean) {
  const items = working ? [{ custom: { displayStatus: 'waiting' } } as SessionItem] : [];
  act(() =>
    useWorkerSessions.setState({ workers: { local: { online: true, items, projects: [], bots: {}, unread: [] } } }),
  );
}

it('keeps waiting through a new turn and offers cancellation before restarting', () => {
  vi.useFakeTimers();
  const install = vi.spyOn(getHost().updates, 'install');
  sessions(true);
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  menu();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent('Stops 1 session');
  const wait = () => fireEvent.click(screen.getByTestId('title-bar-update-wait'));
  const advance = (ms: number) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  wait();
  sessions(false);
  advance(9000);
  sessions(true);
  advance(2000);
  expect(install).not.toHaveBeenCalled();
  wait();
  sessions(false);
  advance(11000);
  expect(install).not.toHaveBeenCalled();
  sessions(true);
  wait();
  sessions(false);
  advance(10000);
  expect(install).toHaveBeenCalledOnce();
});

it('replaces stalled progress with retry after a failed automatic download', async () => {
  vi.spyOn(getHost().updates, 'download').mockRejectedValue(new Error('offline'));
  useAppUpdate.setState({ status: { state: 'available', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Update failed' });
  menu();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent('Try again');
});
