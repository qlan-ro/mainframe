import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { connected } from './facade-kit';
import { AcpNotificationRouter } from '../notification-router';

beforeEach(() => vi.spyOn(console, 'warn').mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

it('routes validated completion and normalizes absent aborted to false', () => {
  const router = new AcpNotificationRouter(
    () => {},
    () => {},
  );
  const completed = vi.fn();
  router.onReplayComplete(completed);
  for (const params of [{ sessionId: 'a' }, { sessionId: 'b', aborted: false }, { sessionId: 'c', aborted: true }]) {
    router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/replay_complete', params });
  }
  expect(completed.mock.calls).toEqual([
    ['a', false],
    ['b', false],
    ['c', true],
  ]);
});

it('does not dispatch malformed markers or invoke legacy queue completion', () => {
  const router = new AcpNotificationRouter(
    () => {},
    () => {},
  );
  const completed = vi.fn();
  const queue = vi.fn();
  router.onReplayComplete(completed);
  router.onQueueState(queue);
  for (const params of [{ sessionId: 'a', aborted: 'yes' }, { aborted: false }, { sessionId: 2 }]) {
    router.handleNotification({ jsonrpc: '2.0', method: '_mainframe.dev/replay_complete', params });
  }
  expect(completed).not.toHaveBeenCalled();
  expect(queue).not.toHaveBeenCalled();
});

it('ignores unsolicited facade markers and disposed listeners', async () => {
  const { client, socket } = await connected();
  const completed = vi.fn();
  client.onReplayComplete(completed);
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/replay_complete', params: { sessionId: 'chat' } });
  expect(completed).not.toHaveBeenCalled();
  client.disconnect();
});

it('stops delivery to an unsubscribed completion listener', async () => {
  const { replayConnected, replyResume, marker } = await import('./facade-kit');
  const { client, socket } = await replayConnected();
  const completed = vi.fn();
  client.onReplayComplete(completed)();
  const pending = client.resume('chat', '');
  replyResume(socket);
  marker(socket);
  await pending;
  expect(completed).not.toHaveBeenCalled();
  client.disconnect();
});
