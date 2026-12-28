/** Archiving a session without a worktree. */
import { act, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  alert,
  answer,
  appState,
  archiveFromScreen,
  archives,
  nav,
  other,
  pass,
  press,
  row,
  sideChat,
  start,
  stored,
  swipe,
  worker,
} from './archive-app';
import { workerChat } from '../../../lib/__tests__/fake-worker';
import { switchServer } from '../../../lib/switch-server';
import { useChatsStore } from '../../../store/chats';

it('takes an idle session off the list at once, and archives it when the Undo time has passed', async () => {
  await start([workerChat('Plans'), workerChat('Notes')]);
  swipe('Plans');
  await pass(5000);
  expect(row('Plans')).toBeNull();
  expect(screen.getByTestId('toast')).toHaveTextContent(/^Session archivedUndo$/);
  expect(archives()).toEqual([]);
  await pass(2000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive-idle']);
  expect(row('Plans')).toBeNull();
  expect(row('Notes')).toBeVisible();
});

it('says beside Undo that the side chat goes too, and loses nothing on Undo', async () => {
  await start([workerChat('Plans', { sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  await pass(3000);
  expect(screen.getByTestId('toast')).toHaveTextContent('Its side chat will be deleted and can’t be restored.');
  await press('Undo');
  expect(row('Plans')).toBeVisible();
  await pass(20_000);
  expect(worker.changes).toEqual([]);
  expect(stored('aside')).toEqual(sideChat);
});

it.each([
  ['working', { displayStatus: 'working' }],
  ['waiting', { displayStatus: 'waiting', waitingReason: 'plan' }],
  ['side chat working', { sideChatId: 'aside', sideChatRunning: true }],
  ['side chat waiting', { sideChatId: 'aside', sideChatWaiting: true }],
  ['delegated agent waiting', { delegatedWaiting: true }],
  ['decision waiting', { decisionWaiting: true }],
  ['held message', { agentOutbox: [{ entryId: 'held', fromChatId: 'boss', preview: 'Done' }] }],
] satisfies [string, Partial<Chat>][])(
  'asks first and says what stops and what is deleted: %s',
  async (_name, state) => {
    await start([workerChat('Plans', state), sideChat]);
    swipe('Plans');
    await pass(10_000);
    expect(archives()).toEqual([]);
    expect(row('Plans')).toBeVisible();
    const [title, message] = alert.mock.calls[0]!;
    expect(title).toBe('Archive session?');
    expect(message).toContain('Archiving stops this session');
    expect(message?.includes('Its side chat is deleted')).toBe('sideChatId' in state);

    await answer('Archive');
    expect(archives()).toHaveLength(1);
    expect(row('Plans')).toBeNull();
    // What the archive stopped or deleted does not come back, so nothing offers to undo it.
    expect(screen.queryByText('Undo')).toBeNull();
  },
);

it.each([
  ['another turn', () => worker.update({ id: 'Plans', updatedAt: '2026-12-01T11:00:00.000Z' })],
  [
    'a side chat that ran and finished',
    () => {
      worker.update({ id: 'Plans', sideChatRunning: true });
      worker.update({ id: 'Plans', sideChatRunning: false });
    },
  ],
])('keeps a session that changed during the Undo time: %s', async (_name, change) => {
  await start([workerChat('Plans')]);
  swipe('Plans');
  await pass(2000);
  act(change);
  await pass(5000);
  expect(archives()).toEqual([]);
  expect(row('Plans')).toBeVisible();
  expect(screen.getByTestId('toast')).toHaveTextContent('The session changed. It wasn’t archived.');
});

it('stops the Undo time while the app is in the background', async () => {
  await start([workerChat('Plans')]);
  swipe('Plans');
  await pass(4000);
  await appState('background');
  await pass(60_000);
  expect(archives()).toEqual([]);
  await appState('active');
  await pass(5000);
  expect(screen.getByText('Undo')).toBeVisible();
  expect(archives()).toEqual([]);
  await pass(2000);
  expect(archives()).toHaveLength(1);
});

it('keeps the session and says why when the worker is out of reach once the Undo time has passed', async () => {
  await start([workerChat('Plans')]);
  swipe('Plans');
  await pass(2000);
  worker.online = false;
  act(() => worker.dropSockets());
  await pass(5000);
  expect(archives()).toEqual([]);
  expect(row('Plans')).toBeVisible();
  expect(alert).toHaveBeenCalledWith('Could not archive session', expect.any(String));
});

it('keeps a side chat that was used while the connection was down', async () => {
  await start([workerChat('Plans', { sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  await pass(1000);
  act(() => worker.dropSockets());
  worker.chats = worker.chats.map((chat) =>
    chat.id === 'aside' ? { ...chat, updatedAt: '2026-12-01T11:00:00.000Z' } : chat,
  );
  await pass(6000);
  expect(stored('Plans')?.status).toBe('active');
  expect(stored('aside')).toBeDefined();
  expect(row('Plans')).toBeVisible();
});

it.each([
  ['GET /api/chats/aside', 100],
  ['GET /api/chats/Plans', 7000],
  ['POST /api/chats/Plans/archive-idle', 7000],
])('keeps a side chat that changed before %s arrived', async (request, wait) => {
  await start([workerChat('Plans', { sideChatId: 'aside' }), { ...sideChat }]);
  const release = worker.delay(request);
  swipe('Plans');
  await pass(wait);
  stored('aside')!.updatedAt = '2026-12-01T11:00:00.000Z';
  release();
  await pass(7000);
  expect(stored('Plans')?.status).toBe('active');
  expect(stored('aside')).toBeDefined();
  expect(row('Plans')).toBeVisible();
});

it('asks first once the worker said that something started meanwhile', async () => {
  await start([workerChat('Plans', { sideChatId: 'aside' }), sideChat]);
  swipe('Plans');
  Object.assign(stored('Plans')!, { sideChatRunning: true });
  await pass(7000);
  expect(archives()).toEqual([]);
  swipe('Plans');
  expect(alert.mock.calls.at(-1)?.[0]).toBe('Archive session?');
});

it('gives each of several sessions its own Undo time, one after the other', async () => {
  await start([workerChat('Plans'), workerChat('Notes')]);
  swipe('Plans');
  swipe('Notes');
  await pass(5000);
  expect([row('Plans'), row('Notes')]).toEqual([null, null]);
  await pass(2000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive-idle']);
  await press('Undo');
  await pass(20_000);
  expect(archives()).toHaveLength(1);
  expect(row('Notes')).toBeVisible();
});

it('archives on the worker the session is on after switching to another', async () => {
  await start([workerChat('Plans')]);
  swipe('Plans');
  await pass(1000);
  await act(async () => void switchServer('den'));
  await pass(8000);
  expect(archives()).toEqual(['POST /api/chats/Plans/archive-idle']);
  expect(other.changes).toEqual([]);
});

it('leaves the session screen at once and opens it again on Undo', async () => {
  await start([workerChat('Plans')], 'Plans');
  archiveFromScreen();
  expect(nav.dismissTo).toHaveBeenCalledExactlyOnceWith('/(tabs)/sessions');
  await pass(1000);
  await press('Undo');
  expect(nav.push).toHaveBeenCalledExactlyOnceWith('/chat/Plans');
  await pass(20_000);
  expect(archives()).toEqual([]);
});

it.each([
  ['the session list', undefined, 'other', 0],
  ['the session itself', 'Plans', 'Plans', 1],
  ['another session', 'Plans', 'other', 0],
])('after a confirmed archive, goes to the list only from the session itself: %s', async (_name, open, shown, left) => {
  await start([workerChat('Plans', { displayStatus: 'working' })], open);
  if (open) archiveFromScreen();
  else swipe('Plans');
  act(() => useChatsStore.setState({ focusedChatId: shown }));
  await answer('Archive');
  expect(screen.getByTestId('toast')).toHaveTextContent('Session archived');
  expect(nav.dismissTo).toHaveBeenCalledTimes(left);
});

it('puts a session back whose archive was refused, with the worker’s reason', async () => {
  await start([workerChat('Plans', { displayStatus: 'working' })]);
  worker.refusal = 'The session did not stop, so nothing was archived. Try again.';
  swipe('Plans');
  await answer('Archive');
  expect(alert).toHaveBeenLastCalledWith('Could not archive session', worker.refusal);
  expect(row('Plans')).toBeVisible();
});

it('discards a temporary session only after a yes', async () => {
  await start([workerChat('Scratch', { temporary: true })]);
  swipe('Scratch');
  await pass(10_000);
  expect(worker.changes).toEqual([]);
  await answer('Discard');
  expect(worker.changes).toEqual(['POST /api/chats/Scratch/discard']);
  expect(row('Scratch')).toBeNull();
});
