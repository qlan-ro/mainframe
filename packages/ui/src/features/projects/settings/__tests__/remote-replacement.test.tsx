import type { Chat } from '@qlan-ro/mainframe-types';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cloud, signIn, signOut } from './cloud-net';
import {
  coordinatorSlot,
  pinConversation,
  recordOpened,
  setCoordinatorWorker,
  usePlacement,
} from '../../placement/placement-store';
import { coordinator, listing } from './fixtures';
import { net, refuse, resetNet, showSettings, writes } from './worker-net';

vi.mock('@/lib/host', () => ({
  getHost: () => ({
    daemons: {
      list: async () => [{ id: 'studio', kind: 'remote', label: 'Studio', host: 'studio.example' }],
      getToken: async () => 'studio-token',
    },
  }),
}));
vi.mock('@/lib/session-nav', () => ({ openSessionById: () => true, openSessionOn: vi.fn(async () => true) }));
vi.mock('../../../sessions/runtime/use-thread-items', () => ({ useThreadItems: () => [] }));

const origin = { workerId: 'local', projectId: 'p' };
const slot = coordinatorSlot(origin);
const studio = { workerId: 'studio', projectId: 'sp', chatId: 'there' };

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
}));

beforeEach(() => {
  resetNet();
  net.bots.studio = listing({ ...coordinator, id: 'remote', chatId: 'there' });
});
afterEach(() => {
  act(signOut);
  vi.unstubAllGlobals();
});

async function openReplacement() {
  showSettings();
  fireEvent.click(await screen.findByTestId('bot-row-coordinator-open'));
  await userEvent.click(await screen.findByTestId('bot-menu-coordinator'));
  await userEvent.click(screen.getByTestId('coordinator-replace-open'));
  await screen.findByLabelText('Name');
}

async function replace() {
  await openReplacement();
  submit('Ada');
}

function submit(value: string) {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value } });
  fireEvent.click(screen.getByTestId('coordinator-replace-confirm'));
}

const replacements = () => writes().filter(({ path }) => path.endsWith('/coordinator'));

it('replaces the coordinator where its conversation runs before opening the new one', async () => {
  setCoordinatorWorker(origin, 'studio');
  recordOpened(slot, studio);
  net.answer = ({ path, worker }) => {
    if (path.endsWith('/coordinator'))
      net.bots[worker] = listing({ ...coordinator, id: 'ada', name: 'Ada', chatId: null });
    if (path.endsWith('/conversation')) return Response.json({ success: true, data: { id: 'opened' } });
    return undefined;
  };
  await replace();
  await waitFor(() => expect(writes().some(({ path }) => path.endsWith('/conversation'))).toBe(true));
  expect(replacements().map((r) => r.worker)).toEqual(['studio', 'local']);
  expect(writes()).toContainEqual(
    expect.objectContaining({
      worker: 'studio',
      path: '/api/projects/sp/bots/coordinator',
      body: expect.objectContaining({ previousId: 'remote', name: 'Ada' }),
    }),
  );
  expect(writes().slice(-1)[0]).toMatchObject({ worker: 'studio', path: '/api/projects/sp/bots/ada/conversation' });
});

const server = { command: 'pnpm start', port: 4000 };
const task = { id: 's', kind: 'bash' as const, description: 'Server', startedAt: 1, server };

it.each<[string, typeof pinConversation, Partial<Chat>]>([
  ['a running turn', pinConversation, { isRunning: true }],
  ['a pending request', recordOpened, { displayStatus: 'waiting' }],
  ['work after the turn', pinConversation, { isRunning: false, displayStatus: 'working' }],
  ['a running side chat', pinConversation, { sideChatId: 'side', sideChatRunning: true }],
  ['a waiting side chat', pinConversation, { sideChatId: 'side', sideChatWaiting: true }],
  ['a waiting delegate', pinConversation, { delegatedWaiting: true }],
  ['a pending decision', pinConversation, { decisionWaiting: true }],
  ['a computer approval', pinConversation, { computerWaiting: 'press' }],
  ['a queued result', pinConversation, { agentOutbox: [{ entryId: 'e', fromChatId: 'c', preview: 'Done' }] }],
  [
    'a server still running',
    pinConversation,
    { displayStatus: 'idle', backgroundActivity: { total: 1, byKind: { bash: 1 }, tasks: [task] } },
  ],
])('checks the remote chat for %s before publishing even when the next chat starts here', async (_, place, status) => {
  await signIn('owner');
  await openReplacement();
  act(() => place(slot, studio));
  net.answer = ({ path }) =>
    path === '/api/chats/there' ? Response.json({ success: true, data: { id: 'there', ...status } }) : undefined;
  submit('Ada');
  await act(async () => undefined);
  expect(cloud.writes).toEqual([]);
  expect(await screen.findByRole('alert')).toHaveTextContent('Wait for the coordinator to finish first.');
  expect(replacements()).toEqual([]);
  net.answer = () => undefined;
  submit('Ada');
  await waitFor(() => expect(replacements().map((r) => r.worker)).toEqual(['studio', 'local']));
  await waitFor(() => expect(usePlacement.getState().pins[slot]).toBeUndefined());
  expect(usePlacement.getState().opened[slot]).toBeUndefined();
});

it('keeps the pinned coordinator when work starts after preflight and retries the published revision', async () => {
  await signIn('owner');
  await openReplacement();
  act(() => pinConversation(slot, studio));
  const conflict = 'The session isn’t idle (queued messages). It wasn’t archived.';
  net.answer = ({ path }) => (path.endsWith('/coordinator') ? refuse(409, conflict) : undefined);
  submit('Ada');
  expect(await screen.findByRole('alert')).toHaveTextContent(conflict);
  expect(usePlacement.getState().pins[slot]).toEqual(studio);
  expect(screen.getByLabelText('Name')).toHaveValue('Ada');
  expect(writes()).toMatchObject([{ worker: 'studio', body: { previousId: 'remote', cloudRevision: 5 } }]);
  net.answer = () => undefined;
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(usePlacement.getState().pins[slot]).toBeUndefined());
  expect(cloud.writes).toHaveLength(1);
  expect(replacements()).toMatchObject([
    { worker: 'studio' },
    { worker: 'studio', body: { previousId: 'remote', cloudRevision: 5 } },
    { worker: 'local', body: { previousId: 'coordinator', cloudRevision: 5 } },
  ]);
});

it('checks the local chat before changing the preferred remote worker', async () => {
  setCoordinatorWorker(origin, 'studio');
  net.answer = ({ path }) =>
    path === '/api/chats/home'
      ? Response.json({ success: true, data: { id: 'home', displayStatus: 'waiting' } })
      : undefined;
  await replace();
  expect(await screen.findByRole('alert')).toHaveTextContent('Wait for the coordinator to finish first.');
  expect(replacements()).toEqual([]);
});

it('ignores a deleted conversation but stops when its status is unknown', async () => {
  setCoordinatorWorker(origin, 'studio');
  net.answer = ({ path }) => (path === '/api/chats/there' ? refuse(503, 'Try later.') : undefined);
  await replace();
  expect(await screen.findByRole('alert')).toHaveTextContent('Try later.');
  expect(replacements()).toEqual([]);
  net.answer = ({ path }) => (path === '/api/chats/there' ? refuse(404, 'Chat deleted.') : undefined);
  submit('Ada');
  await waitFor(() => expect(replacements().map((r) => r.worker)).toEqual(['studio', 'local']));
});

it.each(['Ada', 'Nova'])('resumes with %s after only the remote replacement succeeded', async (name) => {
  setCoordinatorWorker(origin, 'studio');
  let failed = false;
  net.answer = ({ path, worker, body }) => {
    if (!path.endsWith('/coordinator')) return;
    if (worker === 'local' && !failed) {
      failed = true;
      return refuse(500, 'Disk is full.');
    }
    const current = net.bots[worker].bots[0]!;
    const next = body as { name: string; previousId: string };
    if (current.id !== next.previousId && current.name !== next.name) return refuse(409, 'Already replaced.');
    const bot =
      current.id === next.previousId
        ? { ...current, id: next.name.toLowerCase(), name: next.name, chatId: null }
        : current;
    net.bots[worker] = listing(bot);
    return Response.json({ success: true, data: bot });
  };
  await replace();
  expect(await screen.findByRole('alert')).toHaveTextContent('Disk is full.');
  submit(name);
  await waitFor(() => expect(net.bots.local.bots[0]?.name).toBe(name));
  expect(net.bots.studio.bots[0]?.name).toBe(name);
  expect(replacements().filter((r) => r.worker === 'studio')).toHaveLength(name === 'Ada' ? 1 : 2);
});

it('applies the latest Cloud revision before opening a chat when a retry returns to the first name', async () => {
  setCoordinatorWorker(origin, 'studio');
  await signIn('owner');
  net.answer = ({ worker, path, body }) => {
    if (!path.endsWith('/coordinator')) return;
    const { name, cloudRevision } = body as { name: string; cloudRevision: number };
    if (worker === 'local' && cloudRevision === 5) return refuse(500, 'Local failed.');
    if (worker === 'studio' && cloudRevision === 6) return refuse(500, 'Studio failed.');
    const bot = { ...coordinator, name, id: name + cloudRevision, chatId: 'chat' + cloudRevision };
    net.bots[worker] = { ...listing(bot), coordinatorRevision: cloudRevision };
    return Response.json({ success: true, data: bot });
  };
  await replace();
  expect(await screen.findByRole('alert')).toHaveTextContent('Local failed.');
  await act(async () => submit('Nova'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Studio failed.');
  await act(async () => submit('Ada'));
  await waitFor(() => expect(net.bots.local.coordinatorRevision).toBe(7));
  expect(net.bots.studio.coordinatorRevision).toBe(7);
  expect(
    replacements()
      .slice(-2)
      .map((r) => r.worker),
  ).toEqual(['studio', 'local']);
});
