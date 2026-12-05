import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ControlResponse } from '@qlan-ro/mainframe-types';
import { ChatSession } from '../session';
import { FakeSessionClient, fakeSink, gateRequest, agentMessage, replayReply, idle } from './session-kit';

let client: FakeSessionClient;
let sink: ReturnType<typeof fakeSink>;
let session: ChatSession;
const answer: ControlResponse = {
  requestId: 'req_001',
  toolUseId: 'toolu_01A',
  toolName: 'Bash',
  behavior: 'allow',
  updatedInput: {},
};
beforeEach(async () => {
  vi.useFakeTimers();
  client = new FakeSessionClient();
  client.mainframeCapabilities = { replayComplete: true };
  client.resume.mockResolvedValue(replayReply(1));
  sink = fakeSink();
  session = new ChatSession('chat', sink);
  await session.attach(client);
  client.emitUpdate('chat', agentMessage('A', 'accepted'));
  client.emitUpdate('chat', idle());
  client.emitReplayComplete('chat');
  client.resume.mockResolvedValue(replayReply(1, true));
  await session.attach(client);
});
afterEach(() => {
  session.detach();
  vi.useRealTimers();
});

it('keeps gates independently actionable during staging and ignores answered redelivery', () => {
  client.emitGate(42, gateRequest('chat'));
  session.answerGate(answer, 'allow-once');
  expect(client.respondPermission.mock.lastCall![0]).toBe(42);
  expect(sink.setGate).toHaveBeenLastCalledWith(null);
  const count = sink.setGate.mock.calls.length;
  client.emitGate(42, gateRequest('chat'));
  client.emitReplayComplete('chat');
  expect(sink.setGate).toHaveBeenCalledTimes(count);
});

it('does not let old resolution or redelivery clear or replace a newer gate', () => {
  client.emitGate('gate-req_001', gateRequest('chat'));
  session.answerGate(answer, 'allow-once');
  const { _meta: _old, ...newRequest } = gateRequest('chat');
  client.emitGate('gate-new', newRequest);
  const count = sink.setGate.mock.calls.length;
  client.emitGateResolved('chat', 'gate-req_001');
  client.emitGate('gate-req_001', gateRequest('chat'));
  expect(sink.setGate).toHaveBeenCalledTimes(count);
  expect(sink.setGate.mock.lastCall![0].request.requestId).toBe('new');
  client.emitGateResolved('chat', 'gate-new');
  expect(sink.setGate).toHaveBeenLastCalledWith(null);
});

it('allows a genuinely pending gate to be redelivered on a new connection', () => {
  client.emitGate('gate-req_001', gateRequest('chat'));
  session.answerGate(answer, 'allow-once');
  client.replaceConnection();
  client.emitGate('gate-req_001', gateRequest('chat'));
  expect(sink.setGate.mock.lastCall![0].request.requestId).toBe('req_001');
});

it('publishes staged queue IDs together with the replacement and live queue edits immediately', async () => {
  const queue = { messageId: 'queued-id', chatId: 'chat', uuid: 'q', content: 'later', timestamp: 'now' };
  client.emitUpdate('chat', agentMessage('B', 'replacement'));
  client.emitQueueState('chat', [queue]);
  await vi.advanceTimersByTimeAsync(1000);
  expect(sink.publishTranscript).toHaveBeenCalledOnce();
  client.emitReplayComplete('chat');
  expect(sink.publishTranscript.mock.lastCall![0].messages.map((m) => m.id)).toEqual(['B', 'queued-id']);
  client.emitQueueState('chat', [{ ...queue, content: 'edited' }]);
  await vi.advanceTimersByTimeAsync(0);
  expect(sink.setMessages.mock.lastCall![0].at(-1).content).toEqual([{ type: 'text', text: 'edited' }]);
  client.emitQueueState('chat', []);
  await vi.advanceTimersByTimeAsync(0);
  expect(sink.setMessages.mock.lastCall![0].map((m: { id: string }) => m.id)).toEqual(['B']);
});

it('correlates a numeric resolution with the carried request identity', () => {
  client.emitGate(42, gateRequest('chat'));
  client.emitGateResolved('chat', '42');
  expect(sink.setGate).toHaveBeenLastCalledWith(null);
  const count = sink.setGate.mock.calls.length;
  client.emitGate(42, gateRequest('chat'));
  expect(sink.setGate).toHaveBeenCalledTimes(count);
});
