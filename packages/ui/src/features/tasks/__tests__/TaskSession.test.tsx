/** A shared task's Start: one chat per start, whichever step of it failed the first time. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AdapterInfo, Chat } from '@qlan-ro/mainframe-types';
import { getChat } from '@/lib/api/chats';
import { applySetupConfig } from '@/lib/daemon/acp-session-config';
import { createAcpSession } from '@/lib/daemon/acp-sessions';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { seedAdapters } from '@/store/adapters';
import { TaskSession } from '../TaskSession';

const PORT = 31532;
const aui = vi.hoisted(() => ({ threads: {} as object, composer: {} as object }));
vi.mock('@assistant-ui/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@assistant-ui/react')>()),
  useAui: () => aui,
}));
vi.mock('@/lib/api/chats');
vi.mock('@/lib/daemon/acp-sessions');
vi.mock('@/lib/daemon/acp-session-config');
vi.mock('@/lib/toast', () => ({ mfToast: { error: vi.fn() } }));
vi.mock('@/lib/api/settings', () => ({ getProviderSettings: async () => ({ claude: { defaultModel: 'opus' } }) }));

let text: string;
const switchToThread = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  text = '';
  seedAdapters([{ id: 'claude', name: 'Claude', installed: true, models: [{ id: 'opus' }] } as unknown as AdapterInfo]);
  aui.threads = {
    getState: () => ({ mainThreadId: switchToThread.mock.lastCall?.[0] ?? 'origin', threadItems: [] }),
    reload: async () => {},
    switchToThread,
  };
  aui.composer = { getState: () => ({ text }), setText: (next: string) => void (text = next) };
  vi.mocked(createAcpSession).mockResolvedValue({ id: 'chat-1' } as Chat);
  vi.mocked(getChat).mockResolvedValue({ id: 'chat-1' } as Chat);
});

it.each([
  ['the reply to its creation was lost', () => vi.mocked(createAcpSession).mockRejectedValueOnce(new Error('lost')), 2],
  ['its settings were not taken', () => vi.mocked(applySetupConfig).mockRejectedValueOnce(new Error('busy')), 1],
])('goes on with the same chat and one first message after %s', async (_what, fail, creations) => {
  fail();
  render(
    <DaemonPortProvider port={PORT}>
      <TaskSession id="issue:p1:i1" projectId="app" text="Fix the login" detail />
    </DaemonPortProvider>,
  );
  const start = screen.getByRole('button', { name: 'Start session' });
  await userEvent.click(start);
  await waitFor(() => expect(start).toBeEnabled());
  expect(switchToThread).not.toHaveBeenCalled();
  await userEvent.click(start);
  await waitFor(() => expect(switchToThread).toHaveBeenCalledExactlyOnceWith('chat-1'));

  const drafts = vi.mocked(createAcpSession).mock.calls.map(([, , draft]) => draft);
  expect(drafts).toHaveLength(creations);
  expect(new Set(drafts.map((draft) => draft.requestId)).size).toBe(1);
  expect(drafts[0]).toMatchObject({ taskKey: 'issue:p1:i1', requestId: expect.any(String) });
  await waitFor(() => expect(text).toBe('Fix the login'));
});
