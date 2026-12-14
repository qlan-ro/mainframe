import { beforeEach, afterEach, expect, it, vi } from 'vitest';
import { NotSentError } from '@qlan-ro/mainframe-client-core';
import {
  createChatThreadState,
  reduceChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpSessionAttachment } from '@/features/chat/controller/acp-session-attachment';
import { makeHost } from '@/features/chat/controller/__tests__/acp-attachment-support';
import { connectedClient, initializeResult, setupClient } from './acp-client-test-kit';

const STREAMING = { authoritativeItemStreaming: true };
const RUNNING = {
  method: 'session/update',
  params: { sessionId: 'chat', update: { sessionUpdate: 'state_update', state: 'running' } },
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('negotiates the pinned version and installs capabilities before back-to-back session and cursor traffic', async () => {
  const { client, dial } = setupClient();
  const bundle = makeHost();
  let state = createChatThreadState('chat');
  const events: string[] = [];
  bundle.host.dispatch = (event) => {
    state = reduceChatThreadState(state, event);
    events.push(event.type);
  };
  const attachment = new AcpSessionAttachment(bundle.host);
  attachment.bindClient(client);
  client.onSessionUpdate(() => {
    expect(state.authoritativeItemStreaming).toBe(true);
    expect([client.connected, client.connectionGeneration]).toEqual([true, 1]);
    events.push('session');
  });
  client.onCursor(() => {
    expect(state.authoritativeItemStreaming).toBe(true);
    events.push('cursor');
  });

  const { socket, done } = await dial();
  const extensions = { revisionCursors: true, replayResultPreviews: true, compressedReplay: true, heartbeat: true };
  expect(socket.sent[0]).toMatchObject({
    method: 'initialize',
    params: {
      protocolVersion: 2,
      capabilities: { elicitation: { form: {} }, _meta: { '_mainframe.dev': extensions } },
    },
  });
  expect(socket.sent[0]).not.toHaveProperty('params._meta');
  const completed = done.then(() => events.push('resolved'));
  const accepted = { ...STREAMING, revisionCursors: true };
  socket.reply({ result: initializeResult(accepted, 2, { scratchRoot: '/data/scratch' }) });
  expect(client.mainframeCapabilities).toEqual(accepted);
  expect(client.sessionCapabilities).toEqual({ scratchRoot: '/data/scratch' });
  socket.receive(RUNNING);
  socket.receive({ method: '_mainframe.dev/cursor', params: { sessionId: 'chat', epoch: 'e1', revision: 1 } });
  expect(events).toEqual(['capabilities.updated', 'session', 'cursor']);
  await completed;
  expect(events).toEqual(['capabilities.updated', 'session', 'cursor', 'resolved']);
  attachment.dispose();
});

it.each([
  undefined,
  {},
  { authoritativeItemStreaming: false },
  { authoritativeItemStreaming: 'true' },
  { itemCreationMarkers: true },
])('keeps streaming support over a dropped socket, and loses it when the next daemon answers %j', async (flags) => {
  const { client, dial } = setupClient();
  const seen: unknown[] = [];
  const unsubscribed = vi.fn();
  client.onCapabilitiesChanged((value) => seen.push(value?.authoritativeItemStreaming === true));
  client.onCapabilitiesChanged(unsubscribed)();
  const first = await dial();
  first.socket.reply({ result: initializeResult(STREAMING) });
  await first.done;
  first.socket.close();
  expect(client.mainframeCapabilities).toEqual(STREAMING);

  const next = await dial();
  next.socket.reply({ result: initializeResult(flags) });
  await next.done;
  expect(seen).toEqual([true, false]);
  expect(unsubscribed).not.toHaveBeenCalled();
});

it('publishes a reconnect another chat started, before this chat receives its delayed gap', async () => {
  const { client, socket, dial } = await connectedClient({});
  const bundle = makeHost();
  const attachment = new AcpSessionAttachment(bundle.host);
  attachment.bindClient(client);
  const gap = vi.fn();
  client.onGap(gap);
  socket.close();
  // A gap now would make every session resume over a dead socket.
  expect(client.connected).toBe(false);
  expect(gap).not.toHaveBeenCalled();

  const next = await dial();
  next.socket.reply({ result: initializeResult(STREAMING) });
  await next.done;
  expect(gap).not.toHaveBeenCalled();
  expect(bundle.dispatch).toHaveBeenLastCalledWith({ type: 'capabilities.updated', ...STREAMING });
  expect(next.socket.sent).toHaveLength(1);
  attachment.dispose();
});

it.each([
  ['an error reply', { error: { code: -32001, message: 'unsupported' } }, { code: -32001 }],
  [
    'the daemon refusing the pinned version',
    { error: { code: -32022, message: 'unsupported version' } },
    { code: -32022 },
  ],
  [
    'an unsupported protocol version',
    { result: initializeResult({}, 99) },
    { message: expect.stringContaining('unsupported protocol version') },
  ],
])('a handshake that fails with %s changes nothing and leaves room for a retry', async (_name, answer, error) => {
  const { client, socket: first, dial } = await connectedClient(STREAMING);
  const negotiated = vi.fn();
  const updates = vi.fn();
  client.onCapabilitiesChanged(negotiated);
  client.onSessionUpdate(updates);
  first.close();

  const failed = await dial();
  const failure = failed.done.catch((reason: unknown) => reason);
  failed.socket.reply(answer);
  expect(await failure).toMatchObject(error);
  expect(failed.socket.closed).toBe(true);
  expect(client.connected).toBe(false);
  const prompt = () => client.prompts.start({ sessionId: 'chat', prompt: [{ type: 'text', text: 'hi' }] });
  expect(prompt).toThrow(/not connected/);
  expect(prompt).toThrow(NotSentError);
  expect(client.mainframeCapabilities).toEqual(STREAMING);
  expect(negotiated).not.toHaveBeenCalled();
  first.receive(RUNNING);
  failed.socket.receive(RUNNING);
  expect(updates).not.toHaveBeenCalled();

  const retry = await dial();
  retry.socket.reply({ result: initializeResult({}) });
  await retry.done;
  // The dead socket's close event arrives late.
  failed.socket.onclose?.();
  expect(client.connected).toBe(true);
});

it('ignores a late initialize reply from an attempt superseded by a newer connection', async () => {
  const { client, dial } = setupClient();
  const old = await dial();
  client.disconnect();
  const next = await dial();
  next.socket.reply({ result: initializeResult({ authoritativeItemStreaming: false }) });
  await next.done;
  const seen = vi.fn();
  client.onCapabilitiesChanged(seen);

  const rejected = expect(old.done).rejects.toThrow(/superseded/);
  old.socket.reply({ result: initializeResult(STREAMING) });
  await rejected;
  expect(old.socket.closed).toBe(true);
  expect(client.mainframeCapabilities?.authoritativeItemStreaming).toBe(false);
  expect([client.connected, client.connectionGeneration]).toEqual([true, 1]);
  expect(seen).not.toHaveBeenCalled();
});
