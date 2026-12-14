import { Buffer } from 'node:buffer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { binaryFrame, deflateBatch } from '@qlan-ro/mainframe-client-core/test/synthetic-history';
import { REPLAY_BATCH_ENCODING, type SessionUpdate } from '@qlan-ro/mainframe-types';
import { PromptSubmissions } from '@qlan-ro/mainframe-client-core/controller/acp-prompt-submissions';
import { connectedClient } from './acp-client-test-kit';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('routes session updates, gate resolutions and permission requests, and answers a request by its id', async () => {
  const { client, socket } = await connectedClient();
  const updates = vi.fn();
  const gates = vi.fn();
  const requests = vi.fn();
  client.onSessionUpdate(updates);
  client.onGateResolved(gates);
  client.onPermissionRequest(requests);

  const update = { sessionUpdate: 'agent_message_chunk', messageId: 'msg_1', content: { type: 'text', text: 'hi' } };
  socket.receive({ method: 'session/update', params: { sessionId: 'chat_1', update } });
  expect(updates).toHaveBeenCalledExactlyOnceWith('chat_1', update);

  socket.receive({ method: '_mainframe.dev/gate_resolved', params: { sessionId: 'chat_1', requestId: 'gate_1' } });
  expect(gates).toHaveBeenCalledExactlyOnceWith('chat_1', 'gate_1');

  const request = {
    sessionId: 'chat_1',
    title: 'Allow Bash to run this command?',
    options: [{ optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' }],
  };
  socket.receive({ id: 'gate_2', method: 'session/request_permission', params: request });
  expect(requests).toHaveBeenCalledExactlyOnceWith('gate_2', expect.objectContaining(request));

  const outcome = { outcome: 'selected' as const, optionId: 'allow-once' };
  client.respondPermission('gate_2', { outcome });
  expect(socket.sent[socket.sent.length - 1]).toEqual({ jsonrpc: '2.0', id: 'gate_2', result: { outcome } });
});

it.each([
  ['a session update without its update', { method: 'session/update', params: { sessionId: 'chat_1' } }],
  ['a gate resolution with a wrong ID', { method: '_mainframe.dev/gate_resolved', params: { sessionId: 42 } }],
  ['a frame that is no JSON-RPC message', { foo: 'bar' }],
])('warns and drops %s', async (_name, frame) => {
  const { client, socket } = await connectedClient();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const listener = vi.fn();
  client.onSessionUpdate(listener);
  client.onGateResolved(listener);

  expect(() => socket.receive(frame)).not.toThrow();
  expect(warn).toHaveBeenCalledTimes(1);
  expect(listener).not.toHaveBeenCalled();
});

it('arms no silence watchdog when the daemon did not agree to send heartbeats', async () => {
  const { client } = await connectedClient({});
  const gaps = vi.fn();
  client.onGap(gaps);

  vi.advanceTimersByTime(120_000);
  expect(gaps).not.toHaveBeenCalled();
});

it('signals a gap for a skipped heartbeat and for silence past twice the advertised interval', async () => {
  const { client, socket } = await connectedClient({ heartbeatIntervalMs: 4000 });
  const gaps = vi.fn();
  client.onGap(gaps);
  const heartbeat = (sequence: number) => socket.receive({ method: '_mainframe.dev/heartbeat', params: { sequence } });

  heartbeat(1);
  heartbeat(2);
  expect(gaps).not.toHaveBeenCalled();
  heartbeat(4);
  expect(gaps).toHaveBeenCalledTimes(1);

  vi.advanceTimersByTime(7999);
  expect(gaps).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1);
  expect(gaps).toHaveBeenCalledTimes(2);
});

it('prompts, resumes from a cursor, and cancels without waiting for a reply', async () => {
  const { client, socket } = await connectedClient();
  const prompt = client.prompts.start({
    sessionId: 'chat_1',
    prompt: [{ type: 'text', text: 'hello' }],
    idempotencyKey: 'k1',
  });
  expect(socket.sent[1]).toMatchObject({
    method: 'session/prompt',
    params: { sessionId: 'chat_1', prompt: [{ type: 'text', text: 'hello' }], idempotencyKey: 'k1' },
  });
  socket.reply({ result: { messageId: 'message:0:top:m1' } });
  await expect(prompt).resolves.toEqual({ messageId: 'message:0:top:m1' });

  const resume = client.resume({ sessionId: 'chat_1', cwd: '/repo', replayFrom: { type: 'start' } });
  expect(socket.sent[2]).toMatchObject({
    method: 'session/resume',
    params: { sessionId: 'chat_1', cwd: '/repo', replayFrom: { type: 'start' } },
  });
  socket.reply({ result: {} });
  await expect(resume).resolves.toEqual({});

  client.cancel('chat_1');
  expect(socket.sent[3]).toEqual({ jsonrpc: '2.0', method: 'session/cancel', params: { sessionId: 'chat_1' } });
});

const copy = { content: 'hi, edited', messageId: 'q-1', timestamp: 't' };
it.each<[string, object, object, object]>([
  ['agreed to queue snapshots', { queuedPrompts: true }, copy, { draft: copy }],
  ['agreed, with a malformed copy', { queuedPrompts: true }, { content: 7 }, {}],
  ['did not agree to queue snapshots', {}, copy, {}],
])('gives a withdrawn prompt the daemon’s copy only where it %s', async (_name, flags, draft, kept) => {
  const { client, socket } = await connectedClient(flags);
  const submissions = new PromptSubmissions(() => client.prompts);
  const request = { sessionId: 'chat_1', prompt: [{ type: 'text' as const, text: 'hi' }], idempotencyKey: 'k1' };
  const submission = submissions.submit(request, { resendable: true });

  const data = { '_mainframe.dev': { withdrawn: 'session_cancel', draft } };
  socket.reply({ error: { code: -32800, message: 'Request cancelled', data } });

  await expect(submission.outcome).resolves.toEqual({
    kind: 'withdrawn',
    reason: 'session_cancel',
    ...kept,
    error: expect.anything(),
  });
});

it('decodes a binary history frame and a compressed replay batch', async () => {
  vi.useRealTimers();
  const { client, socket } = await connectedClient();
  const update: SessionUpdate = { sessionUpdate: 'usage_update', used: 3, size: 10 };
  const compressed = deflateBatch([update]);
  const applied = vi.fn();
  const replayed = vi.fn();
  client.onSessionUpdate(replayed);
  try {
    const page = client.historyPage({ sessionId: 's', before: 'floor' }, applied);
    socket.reply({ result: { batchFrames: 1, hasMore: false } });
    socket.onmessage?.({ data: binaryFrame(String(socket.sent[1]!.id), 0, 1, 1, compressed) });
    await page;
    expect(applied).toHaveBeenCalledWith(expect.objectContaining({ updates: [update] }));

    const data = Buffer.from(compressed).toString('base64');
    socket.receive({
      method: '_mainframe.dev/replay_batch',
      params: { sessionId: 's', count: 1, encoding: REPLAY_BATCH_ENCODING, data },
    });
    await vi.waitFor(() => expect(replayed).toHaveBeenCalledExactlyOnceWith('s', update));
  } finally {
    client.disconnect();
  }
});
