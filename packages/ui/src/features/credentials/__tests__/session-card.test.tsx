/** Which conversation shows an agent's request to use a credential, above its message box. */
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DesktopThreadComposer } from '@/features/chat/thread/DesktopThreadComposer';
import { SideChatScopeProvider } from '@/features/side-chat/side-chat-scope';
import { resetHostForTesting } from '@/lib/host';
import { CredentialRequestToasts } from '../CredentialRequestToasts';
import { agentRequest, connect, FakeWorker } from './fake-worker';

const bound = vi.hoisted(() => ({ item: {} as { id: string; remoteId?: string } }));
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useAuiState: (read: (state: object) => unknown) =>
    read({ thread: {}, threads: { threadItems: [] }, threadListItem: bound.item }),
}));

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetHostForTesting();
});

it.each<[string, { id: string; remoteId?: string }, string | null, boolean]>([
  ['a session started in this run', { id: '__LOCALID_1', remoteId: 'chat-1' }, null, true],
  ['a session from the list', { id: 'chat-1', remoteId: 'chat-1' }, null, true],
  ['another session', { id: '__LOCALID_2', remoteId: 'chat-2' }, null, false],
  ['a session that is not started', { id: '__LOCALID_3' }, null, false],
  ['a side chat', { id: 'chat-2', remoteId: 'chat-2' }, 'chat-1', true],
  ['a side chat beside the session that asks', { id: 'chat-1', remoteId: 'chat-1' }, 'side-1', false],
])('%s', async (_, item, sideChatId, shows) => {
  bound.item = item;
  const worker = new FakeWorker();
  connect(worker);
  worker.waiting = [agentRequest()];
  const composer = <DesktopThreadComposer variant="side" readOnly />;
  render(
    <>
      <CredentialRequestToasts />
      {sideChatId ? (
        <SideChatScopeProvider value={{ parentChatId: item.id, sideChatId }}>{composer}</SideChatScopeProvider>
      ) : (
        composer
      )}
    </>,
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(screen.queryAllByRole('region', { name: 'Credential permission' })).toHaveLength(shows ? 1 : 0);
});
