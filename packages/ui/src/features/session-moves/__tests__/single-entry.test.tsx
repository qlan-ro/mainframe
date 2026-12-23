/** After a move between the person's own workers one chat stands for both: what the original's worker hears and where it leads. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { MovedTo } from '@qlan-ro/mainframe-types';
import { fakeCloud } from './fake-cloud';
import { conversation, FINGERPRINT, WORKER_ID, type Routes } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({
  log: [] as string[],
  chat: undefined as { id: string; projectId: string; moved?: unknown } | undefined,
}));
vi.mock('@/lib/session-nav', () => ({ openSessionOn: (_: string, id: string) => fake.log.push('opened ' + id) }));
vi.mock('../../daemon/active-daemon-context', async () => {
  const { setActiveDaemon } = await import('@/lib/daemon/active-daemon');
  const change = async (target: Parameters<typeof setActiveDaemon>[0]) => {
    fake.log.push('switched');
    fake.chat = undefined;
    setActiveDaemon(target);
  };
  return { useDaemonSwitch: () => change };
});
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [{ id: 'studio', label: 'Studio' }],
  peekRemoteDaemons: () => [{ id: 'studio', label: 'Studio' }],
  daemonTarget: async (id: string) =>
    id === 'studio' ? { id, kind: 'remote', label: 'Studio', baseUrl: 'http://studio', token: 't' } : undefined,
}));
vi.mock('../../chat/runtime/chat-extras', () => ({ useChatExtras: () => ({ state: { chatConfig: fake.chat } }) }));
vi.mock('../../chat/thread/DesktopThreadComposer', () => ({ DesktopThreadComposer: () => <textarea /> }));
vi.mock('../../chat/composer/strips/BottomStrip', () => ({ BottomStrip: () => null }));

const { getActiveDaemon, setActiveDaemon } = await import('@/lib/daemon/active-daemon');
const { HandOffDialog } = await import('../MoveDialog');
const { MoveAwareComposer } = await import('../MoveAwareComposer');
const mac = getActiveDaemon();
const link = { moveId: 'm1', workerId: `worker:${WORKER_ID}`, projectId: 'dest-north', fingerprint: FINGERPRINT };
const ARRIVED = 'POST /api/chats/c1/move/arrived';
const ACTIVATE = 'POST /api/projects/dest-north/continuations/activate';

beforeEach(() => {
  fake.log = [];
  fake.chat = undefined;
});
afterEach(() => {
  setActiveDaemon(mac);
  vi.unstubAllGlobals();
});

async function move(routes: Routes = {}) {
  const worker = await signIn(fakeCloud(), routes);
  localStorage.setItem(
    'mf:worker-bindings',
    JSON.stringify({ [JSON.stringify(['local', 'p1', 'studio'])]: 'dest-north' }),
  );
  const suggestion = { requestId: 'r', target: { kind: 'worker' as const, name: 'Studio' }, nextStep: null };
  const request = { chatId: 'c1', localId: 'p1', title: conversation.title, adapterId: 'claude', suggestion };
  const close = vi.fn();
  show(<HandOffDialog request={request} close={close} />);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Review' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Hand off to Studio' }));
  return { worker, close };
}

async function openOriginal(moved: MovedTo | undefined, routes: Routes = {}) {
  const worker = await signIn(fakeCloud(), {
    'GET /api/chats/c2/move': link,
    'POST /api/chats/c2/move/arrived': { ok: true },
    ...routes,
  });
  fake.chat = { id: 'c2', projectId: 'p1', moved };
  render(<MoveAwareComposer variant="main" readOnly={false} />);
  await screen.findByTestId('session-moved-note');
  return worker;
}

it('tells the original’s worker which chat to list, before it leaves that worker', async () => {
  const report = vi.fn((body: unknown) => {
    fake.log.push('reported');
    return body;
  });
  const { close } = await move({ [ARRIVED]: report });
  await waitFor(() => expect(close).toHaveBeenCalled());
  expect(report.mock.calls[0]![0]).toMatchObject({ fingerprint: FINGERPRINT, chatId: 'dest-chat' });
  expect(fake.log).toEqual(['reported', 'switched', 'opened dest-chat']);
});

it('leaves the original listed when the chat never opened there', async () => {
  const { worker } = await move({ [ACTIVATE]: () => new TypeError('Failed to fetch') });
  expect(await screen.findByText(/didn’t open yet/)).toBeVisible();
  expect(worker.calls.map(({ key }) => key)).not.toContain(ARRIVED);
});

it('opens the new chat in place of an original that is gone from the lists', async () => {
  await openOriginal({ to: link.workerId, chatId: 'dest-chat' });
  await waitFor(() => expect(fake.log).toEqual(['switched', 'opened dest-chat']));
});

it('stays on the read-only original while the other worker doesn’t answer', async () => {
  const worker = await openOriginal(
    { to: link.workerId, chatId: 'dest-chat' },
    { 'GET /api/projects/continuation-worker-id': () => new TypeError('Failed to fetch') },
  );
  await waitFor(() => expect(worker.calls.some(({ key }) => key.endsWith('continuation-worker-id'))).toBe(true));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Open chat' })).toBeEnabled());
  expect(screen.getByTestId('session-moved-note')).toHaveTextContent('This original is read-only');
  expect(fake.log).toEqual([]);
});

it('waits to be asked while the move isn’t finished, and then finishes it', async () => {
  const worker = await openOriginal({ to: link.workerId });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(fake.log).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Open chat' }));
  await waitFor(() => expect(fake.log).toEqual(['switched', 'opened dest-chat']));
  expect(worker.calls.find(({ key }) => key === 'POST /api/chats/c2/move/arrived')!.body).toEqual({
    moveId: 'm1',
    fingerprint: FINGERPRINT,
    chatId: 'dest-chat',
  });
});
