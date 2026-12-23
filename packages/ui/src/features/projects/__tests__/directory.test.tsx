import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { BotDirectory, Chat, ProjectBot } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { openSessionById } from '@/lib/session-nav';
import { resetBotDirectories, useOpenBot, useBotDirectory, useDirectBot } from '../bot-directory';

vi.mock('@/lib/api/project-bots', () => ({ projectBots: { list: vi.fn(), open: vi.fn() } }));
vi.mock('@/lib/session-nav', () => ({ openSessionById: vi.fn(() => true) }));
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));
vi.mock('../../sessions/runtime/daemon-port-context', () => ({ useDaemonPort: () => 42000 }));
vi.mock('@/store/adapters', () => ({ useAdapters: () => [] }));
vi.mock('@/store/settings', () => ({ useSettingsStore: () => 'codex' }));
function delayDirectory() {
  let resolve!: (value: BotDirectory) => void;
  const promise = new Promise<BotDirectory>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const atlas: ProjectBot = {
  id: 'atlas',
  chatId: null,
  name: 'Atlas',
  coordinator: true,
  shared: false,
  personal: false,
  instructions: '',
  adapterId: null,
  model: null,
  skills: [],
  delegation: 'ask',
  memory: '',
  removedAt: null,
};
const data: BotDirectory = {
  revision: 1,
  projectInstructions: '',
  myInstructions: '',
  bots: [atlas],
  removed: [],
  coordinatorRevision: 0,
};
afterEach(() => {
  act(resetBotDirectories);
  vi.clearAllMocks();
});
it('does not open a stale conversation if the user picks a different project while the first one loads', async () => {
  const slow = delayDirectory();
  vi.mocked(projectBots.list).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(data);
  vi.mocked(projectBots.open).mockResolvedValue({ id: 'selected' } as Chat);
  const { result } = renderHook(() => useOpenBot());
  const first = result.current('old');
  await result.current('next');
  slow.resolve(data);
  await first;
  expect(openSessionById).toHaveBeenCalledExactlyOnceWith('selected');
  expect(projectBots.open).toHaveBeenCalledExactlyOnceWith(42000, 'next', 'atlas', { adapterId: 'codex' });
});
it('discards a late answer from the previous worker, even with the same project ID', async () => {
  const slow = delayDirectory();
  vi.mocked(projectBots.list).mockReturnValueOnce(slow.promise).mockResolvedValueOnce(data);
  const old = renderHook(() => useBotDirectory('project'));
  old.unmount();
  act(resetBotDirectories);
  const { result } = renderHook(() => ({ directory: useBotDirectory('project'), leaked: useDirectBot('foreign') }));
  await waitFor(() => expect(result.current.directory.data).toEqual(data));
  await act(async () => slow.resolve({ ...data, bots: [{ ...atlas, chatId: 'foreign' }] }));
  expect(result.current.leaked).toBeUndefined();
  expect(result.current.directory.data).toEqual(data);
});
