import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { fakeSink } from './session-kit';
import { connected, completeHandshake } from './facade-kit';
import { flush, initializeResult, type FakeSocket } from './fake-socket';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function finishResume(socket: FakeSocket, text: string): void {
  const request = socket.sent.find((frame) => frame.method === 'session/resume')!;
  socket.receive({
    jsonrpc: '2.0',
    id: request.id,
    result: { _meta: { '_mainframe.dev': { fullReplay: true, itemCount: 1 } } },
  });
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'chat',
      update: {
        sessionUpdate: 'agent_message',
        messageId: text,
        content: [{ type: 'text', text }],
      },
    },
  });
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat', refs: [] } });
}

async function orderedHeartbeats(socket: FakeSocket): Promise<void> {
  for (let sequence = 1; sequence <= 5; sequence++) {
    socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/heartbeat', params: { sequence } });
    await vi.advanceTimersByTimeAsync(10_000);
  }
}

it.each(['closed', 'backoff elapsed', 'silent'])(
  'resumes an attached chat exactly once after wake (initial state=%s)',
  async (state) => {
    const h = await connected();
    const sink = fakeSink();
    const session = new ChatSession('chat', sink);
    const attached = session.attach(h.client);
    finishResume(h.socket, 'before');
    await attached;
    const gap = vi.fn();
    h.client.onGap(gap);
    if (state === 'silent') {
      vi.setSystemTime(Date.now() + 30_000);
    } else {
      h.socket.serverClose();
      if (state === 'backoff elapsed') await vi.advanceTimersByTimeAsync(1000);
    }
    h.client.wake();
    h.client.wake();
    if (state === 'silent') {
      await vi.advanceTimersByTimeAsync(4_999);
      expect(h.sockets).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);
    }
    await flush();
    expect(h.sockets).toHaveLength(2);
    expect(gap).not.toHaveBeenCalled();
    const replacement = h.sockets[1]!;
    await completeHandshake(replacement);
    await flush();
    expect(gap).toHaveBeenCalledOnce();
    expect(replacement.sent.filter((frame) => frame.method === 'session/resume')).toHaveLength(1);
    finishResume(replacement, 'after');
    await flush();
    await orderedHeartbeats(replacement);
    expect(gap).toHaveBeenCalledOnce();
    expect(sink.publishTranscript.mock.lastCall![0].messages.map((message) => message.id)).toEqual(['after']);
    session.dispose();
    h.client.disconnect();
  },
);

it('does not notify for a wake handshake superseded before its success continuation', async () => {
  const h = await connected();
  const gap = vi.fn();
  h.client.onGap(gap);
  h.socket.serverClose();
  h.client.wake();
  await flush();
  const obsolete = h.sockets[1]!;
  obsolete.open();
  await flush();
  obsolete.receive({ jsonrpc: '2.0', id: obsolete.sentId(0), result: initializeResult() });
  h.client.disconnect();
  await flush();
  const fresh = h.client.ensureConnected();
  await flush();
  await completeHandshake(h.sockets[2]!);
  await fresh;
  await orderedHeartbeats(h.sockets[2]!);
  expect(gap).not.toHaveBeenCalled();
  expect(h.sockets).toHaveLength(3);
  h.client.disconnect();
});

it('sends zero extra session/resume requests when an attached chat wakes with a fresh heartbeat', async () => {
  const h = await connected();
  const session = new ChatSession('chat', fakeSink());
  const attached = session.attach(h.client);
  finishResume(h.socket, 'before');
  await attached;
  await orderedHeartbeats(h.socket);

  h.client.wake();
  h.client.wake();
  await flush();

  expect(h.sockets).toHaveLength(1);
  expect(h.socket.sent.filter((frame) => frame.method === 'session/resume')).toHaveLength(1);
  session.dispose();
  h.client.disconnect();
});

it('keeps the socket when a buffered heartbeat arrives after 60 seconds in the background', async () => {
  const h = await connected();
  const session = new ChatSession('chat', fakeSink());
  const attached = session.attach(h.client);
  finishResume(h.socket, 'before');
  await attached;
  const gap = vi.fn();
  h.client.onGap(gap);

  h.client.pause();
  await vi.advanceTimersByTimeAsync(60_000);
  h.client.wake();
  await vi.advanceTimersByTimeAsync(1);
  h.socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/heartbeat', params: { sequence: 1 } });
  await vi.advanceTimersByTimeAsync(5_000);

  expect(h.sockets).toHaveLength(1);
  expect(gap).not.toHaveBeenCalled();
  expect(h.socket.sent.filter((frame) => frame.method === 'session/resume')).toHaveLength(1);
  session.dispose();
  h.client.disconnect();
});
