import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { getHost } from '@/lib/host';
import { useAppUpdate } from '@/store/app-update';
import { parkDraft } from '@/features/chat/runtime/draft-stash';
import { TranscriptScopeProvider } from '@/features/chat/messages/turn/transcript-scope';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { useDiffComments } from '@/features/chat/tools/bodies/kept-diff-comments';
import { forgetWorkers } from '@/lib/unsent-shelf';
import { UpdateButton } from './UpdateButton';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  forgetWorkers(() => true);
  useWorkerSessions.setState({ workers: {} });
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

it.each([
  ['error sending request for url (https://github.com/latest.json)', 'no connection'],
  ['update check timed out', 'no connection'],
  ['the update download stopped making progress', 'the download stopped'],
  ['error decoding response body', 'the connection was lost'],
  ['No space left on device (os error 28)', 'the disk is full'],
  ['Permission denied (os error 13)', 'needs an administrator'],
  ['The signature verification failed', 'the download is damaged'],
  ['`Download request failed with status: 503 Service Unavailable`', 'the update server has a problem'],
  ['invalid updater binary format', 'something went wrong'],
])('a download that fails with "%s" says: %s', async (error, reason) => {
  const logged = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(getHost().updates, 'download').mockRejectedValue(error);
  useAppUpdate.setState({ status: { state: 'available', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Update failed' });
  menu();
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent(`MainframeFailed: ${reason}Try again`);
  expect(logged).toHaveBeenCalledWith(expect.any(String), error);
});

it('downloads again on Try again, and still says why when there is no connection yet', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { updates } = getHost();
  const check = vi.spyOn(updates, 'check');
  const download = vi.spyOn(updates, 'download').mockRejectedValue('error sending request for url (x)');
  useAppUpdate.setState({ status: { state: 'available', version: '2.0' } });
  render(<UpdateButton />, { wrapper: TooltipProvider });
  await screen.findByRole('button', { name: 'Update failed' });
  menu();
  fireEvent.click(screen.getByTestId('title-bar-update-app'));
  expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent('Downloading… 0%');
  await waitFor(() => expect(screen.getByTestId('title-bar-update-app')).toHaveTextContent('Failed: no connection'));
  expect(download).toHaveBeenCalledTimes(2);
  expect(check).not.toHaveBeenCalled();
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

const written = (...attachments: File[]) => parkDraft('chat', { text: 'Look at this', attachments });
function comment(text: string) {
  const value = { rootThreadId: 'chat', chatId: 'chat', ancestors: [], pendingToolIds: new Set<string>() };
  const { result } = renderHook(() => useDiffComments('call'), {
    wrapper: ({ children }) => <TranscriptScopeProvider value={value}>{children}</TranscriptScopeProvider>,
  });
  act(() => result.current.write('line', text));
}
const FILE = new File(['a'], 'notes.txt');
it.each<[string, () => void, string | null]>([
  ['nothing about a message, which comes back', () => written(), null],
  ['that an attached file is lost', () => written(FILE), 'Attached files won’t come back, only their names'],
  [
    'where to finish a diff comment',
    () => comment('Why?'),
    'Add or discard unfinished diff comments in Review icons on this Mac before restarting.',
  ],
  [
    'both in one line',
    () => {
      written(FILE);
      comment('Why?');
    },
    'Add or discard unfinished diff comments in Review icons on this Mac before restarting. Attached files won’t come back, only their names',
  ],
  [
    'nothing once the comment is gone',
    () => {
      comment('Why?');
      comment('');
    },
    null,
  ],
])('before a restart it says %s', async (_what, write, line) => {
  vi.spyOn(getHost().updates, 'liveWork').mockResolvedValue(0);
  useAppUpdate.setState({ status: { state: 'downloaded', version: '2.0' } });
  useWorkerSessions.setState({
    workers: {
      local: {
        online: true,
        items: [{ id: 'chat', title: 'Review icons', custom: { temporary: false } } as never],
        projects: [],
        unread: [],
        bots: {},
      },
    },
  });
  write();
  await act(async () => {
    render(<UpdateButton />, { wrapper: TooltipProvider });
  });
  menu();
  expect(screen.queryByTestId('title-bar-update-losses')?.textContent ?? null).toBe(line);
  if (line) expect(screen.getByTestId('title-bar-update-app')).toHaveAccessibleDescription(line);
});
