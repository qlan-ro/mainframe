import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { ChatSession } from '../session';
import { fakeSink } from './session-kit';
import { replayConnected, replyResume, marker } from './facade-kit';
import type { FakeSocket } from './fake-socket';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function frames(socket: FakeSocket, id: string): void {
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'chat',
      update: {
        sessionUpdate: 'agent_message',
        messageId: id,
        content: [{ type: 'text', text: id }],
        _meta: { '_mainframe.dev': { created: true } },
      },
    },
  });
  socket.receive({
    jsonrpc: '2.0',
    method: 'session/update',
    params: { sessionId: 'chat', update: { sessionUpdate: 'state_update', state: 'idle' } },
  });
  socket.receive({ jsonrpc: '2.0', method: '_mainframe.dev/queue_state', params: { sessionId: 'chat', refs: [] } });
}

it('keeps accepted A through synchronous B frames and publishes B only once at completion', async () => {
  const { client, socket } = await replayConnected();
  const sink = { ...fakeSink(), publishTranscript: vi.fn() };
  const session = new ChatSession('chat', sink);
  const first = session.attach(client);
  replyResume(socket);
  frames(socket, 'A');
  marker(socket);
  await first;
  expect(sink.publishTranscript).toHaveBeenCalledOnce();
  sink.publishTranscript.mockClear();
  sink.setMessages.mockClear();
  sink.setRunState.mockClear();
  const second = session.attach(client);
  replyResume(socket, 2);
  frames(socket, 'B');
  await second;
  await vi.advanceTimersByTimeAsync(500);
  expect(sink.publishTranscript).not.toHaveBeenCalled();
  expect(sink.setMessages).not.toHaveBeenCalled();
  expect(sink.setRunState).not.toHaveBeenCalled();
  marker(socket);
  expect(sink.publishTranscript).toHaveBeenCalledOnce();
  expect(sink.publishTranscript.mock.lastCall?.[0]).toMatchObject({
    messages: [{ id: 'B', content: [{ segment: { origin: 'replay' } }] }],
    runState: 'idle',
    historyLoaded: true,
  });
  frames(socket, 'live');
  await vi.advanceTimersByTimeAsync(0);
  expect(sink.setMessages.mock.lastCall?.[0][1].content[0].segment.origin).toBe('live');
  session.dispose();
  client.disconnect();
});

it('never reports initial history loaded when its full replay aborts', async () => {
  const { client, socket } = await replayConnected();
  const sink = { ...fakeSink(), publishTranscript: vi.fn() };
  const session = new ChatSession('chat', sink);
  const pending = session.attach(client);
  replyResume(socket);
  frames(socket, 'partial');
  marker(socket, 'chat', true);
  await pending;
  expect(sink.publishTranscript).not.toHaveBeenCalled();
  expect(sink.replayComplete).not.toHaveBeenCalled();
  expect(sink.setMessages).not.toHaveBeenCalled();
  session.dispose();
  client.disconnect();
});
