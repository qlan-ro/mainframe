import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { UpdateButton } from './UpdateButton';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  act(() => useAppUpdate.setState({ status: { state: 'not-available' } }));
});
const menu = () => fireEvent.pointerDown(screen.getByTestId('title-bar-update'), { button: 0 });
let count = 0;
async function sessions(working: boolean) {
  count = working ? 1 : 0;
  await act(() => vi.advanceTimersByTimeAsync(1000).then(() => {}));
}

it('keeps waiting through a new turn and offers cancellation before restarting', async () => {
  vi.useFakeTimers();
  vi.spyOn(getHost().updates, 'liveWork').mockImplementation(async () => count);
  const install = vi.spyOn(getHost().updates, 'install');
  count = 1;
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  await sessions(true);
  menu();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent('Stops 1 session');
  const wait = () => fireEvent.click(screen.getByTestId('title-bar-update-wait'));
  const advance = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  wait();
  expect(screen.getByTestId('title-bar-update')).toHaveAccessibleName(/1 session left/);
  await sessions(false);
  await advance(9000);
  await sessions(true);
  await advance(2000);
  expect(install).not.toHaveBeenCalled();
  wait();
  await sessions(false);
  await advance(11000);
  expect(install).not.toHaveBeenCalled();
  await sessions(true);
  wait();
  await sessions(false);
  await advance(10000);
  expect(install).toHaveBeenCalledExactlyOnceWith(0);
});

it('replaces stalled progress with retry after a failed automatic download', async () => {
  vi.spyOn(getHost().updates, 'download').mockRejectedValue(new Error('offline'));
  useAppUpdate.setState({ status: { state: 'available', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Update failed' });
  menu();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent(
    'Download failed. Check Settings, General, Updates.Try again',
  );
});

it('says how to finish the update when the daemon cannot report work', async () => {
  vi.spyOn(getHost().updates, 'liveWork').mockRejectedValue(new Error('offline'));
  const install = vi.spyOn(getHost().updates, 'install');
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  await act(async () => {
    render(<UpdateButton />, { wrapper: TooltipProvider });
  });
  menu();
  fireEvent.click(screen.getByTestId('title-bar-update-app'));
  expect(install).not.toHaveBeenCalled();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent(
    'Can’t check for running sessions. Quit and reopen Mainframe to finish the update.',
  );
});
