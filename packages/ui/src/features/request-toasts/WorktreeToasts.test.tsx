import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { toast } from 'sonner';
import { Toaster } from '@/components/ui/sonner';
import * as git from '@/lib/api/git';
import { chatControllerRegistry } from '../sessions/runtime/chat-controller-registry';
import { CHAT_ID, PORT, makeChat, makeController, type ControllerRig } from '../chat/controller/__tests__/acp-test-kit';
import { deferred } from '../chat/controller/__tests__/acp-plane-kit';
import { useRequestToastPreferences as preferences } from './request-toast-preferences';
import { RequestToasts } from './RequestToasts';

vi.mock('@/lib/api/chats', () => ({
  getChat: vi.fn().mockResolvedValue(null),
  getChatWorkflowRuns: vi.fn().mockResolvedValue([]),
  resumeChat: vi.fn().mockResolvedValue(undefined),
}));
const source = vi.hoisted(() => ({ active: '', items: [] as unknown[] }));
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (read: (state: unknown) => unknown) => read({ threadListItem: { remoteId: source.active } }),
}));
vi.mock('../chat/orchestration/use-session-items', () => ({ useSessionItems: () => source.items }));

let rig: ControllerRig;
function app(hasPending = false, isRunning = false) {
  source.items = [
    {
      id: CHAT_ID,
      remoteId: CHAT_ID,
      title: 'Review',
      status: 'regular',
      custom: { status: 'active', hasPending, isRunning },
    },
  ];
  return (
    <>
      <Toaster visibleToasts={5} />
      <RequestToasts port={PORT} />
    </>
  );
}

function raise(branchName: string) {
  const offer = { chatId: CHAT_ID, branchName, worktreePath: '/work/' + branchName, detectedAt: 1 };
  act(() => rig.ws.pushEvent({ type: 'worktree.offer.raised', chatId: CHAT_ID, offer }));
}
function resolve(branchName: string, outcome: 'accepted' | 'dismissed' = 'dismissed') {
  act(() =>
    rig.ws.pushEvent({
      type: 'worktree.offer.resolved',
      chatId: CHAT_ID,
      worktreePath: '/work/' + branchName,
      outcome,
    }),
  );
}
function showOffers(worktreeOffers: boolean) {
  act(() => preferences.setState({ worktreeOffers }));
}

beforeEach(async () => {
  source.active = '';
  preferences.setState({ enabled: { tool: true }, worktreeOffers: true });
  rig = makeController();
  vi.spyOn(chatControllerRegistry, 'getOrCreate').mockReturnValue(rig.ctrl);
  vi.spyOn(git, 'acceptWorktreeOffer').mockResolvedValue(undefined);
  vi.spyOn(git, 'dismissWorktreeOffer').mockResolvedValue(undefined);
  await rig.ctrl.load();
});
afterEach(async () => {
  cleanup();
  toast.dismiss();
  rig.ctrl.dispose();
  vi.restoreAllMocks();
  preferences.persist.clearStorage();
  await new Promise((resolve) => setTimeout(resolve, 250));
});

it('keeps the grouped permission actionable and restores only the pending offer when busy', async () => {
  const view = render(app(true));
  act(() =>
    rig.acpClient.emitPermissionRequest('gate', {
      sessionId: CHAT_ID,
      title: 'Read',
      options: [{ optionId: 'yes', kind: 'allow_once', name: 'Allow once' }],
      _meta: {
        '_mainframe.dev': {
          controlRequest: {
            requestId: 'tool',
            toolUseId: 'read',
            toolName: 'Read',
            input: { file_path: 'README.md' },
            suggestions: [],
          },
        },
      },
    }),
  );
  for (const branch of ['one', 'two', 'three']) raise(branch);
  expect(await screen.findByText('4 pending requests')).toBeInTheDocument();
  showOffers(false);
  await waitFor(() => expect(screen.queryByText('4 pending requests')).toBeNull());
  await act(async () => fireEvent.click(await screen.findByRole('button', { name: 'Allow once' })));
  expect(rig.acpClient.respondCalls.map(({ id }) => id)).toEqual(['gate']);
  view.rerender(app(false, true));
  raise('four');
  for (const branch of ['one', 'two', 'three']) resolve(branch);
  expect(screen.queryByText('New worktree · Review')).toBeNull();
  showOffers(true);
  expect(await screen.findByText(/four\. Available after/)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Switch session' })).toBeDisabled();
  expect(git.acceptWorktreeOffer).not.toHaveBeenCalled();
  expect(git.dismissWorktreeOffer).not.toHaveBeenCalled();
});

it.each([true, false])('keeps restart progress and confirmation with offers enabled=%s', async (enabled) => {
  source.active = CHAT_ID;
  const view = render(app());
  raise('design');
  expect(await screen.findByText('New worktree · Review')).toBeVisible();
  source.active = '';
  view.rerender(app());
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Stay here' })));
  expect(git.dismissWorktreeOffer).toHaveBeenCalledExactlyOnceWith(PORT, CHAT_ID, '/work/design');
  fireEvent.click(screen.getByRole('button', { name: 'Switch session' }));
  expect(await screen.findByText('Switching worktree · Review')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Stay here' })).toBeDisabled();
  if (!enabled) {
    showOffers(false);
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Stay here' })).toBeNull());
    expect(screen.getByText('Switching worktree · Review')).toBeVisible();
  }
  resolve('design', 'accepted');
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Stay here' })).toBeNull());
  expect(screen.getByText('Switching worktree · Review')).toBeVisible();
  act(() => rig.ws.pushEvent({ type: 'chat.updated', chat: makeChat({ worktreePath: '/work/design' }) }));
  expect(await screen.findByText('Session switched worktree')).toBeVisible();
  await waitFor(() => expect(screen.queryByText('Switching worktree · Review')).toBeNull());
  expect(rig.ctrl.getState().switching).toBeNull();
});

it.each([
  ['Switch session', 'acceptWorktreeOffer', 'Could not switch worktree'],
  ['Stay here', 'dismissWorktreeOffer', 'Could not dismiss worktree offer'],
] as const)('reports a failed %s even after muting and restores the offer', async (name, action, error) => {
  const pending = deferred<void>();
  vi.mocked(git[action]).mockImplementationOnce(async () => {
    await pending.promise;
    throw new Error('Offline');
  });
  render(app());
  raise('design');
  fireEvent.click(await screen.findByRole('button', { name }));
  showOffers(false);
  await act(async () => pending.resolve());
  expect(await screen.findByText(error)).toBeVisible();
  await waitFor(() => expect(screen.queryByRole('button', { name })).toBeNull());
  showOffers(true);
  expect(await screen.findByRole('button', { name })).toBeEnabled();
});
