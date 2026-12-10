import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ControlRequest, QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { createChatThreadState, reduceChatThreadState } from '../../src/controller/chat-thread-state';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('keeps pending permissions in the order first asked, and resolves only the one named', () => {
  const ask = (state = createChatThreadState('c'), requestId: string) => {
    vi.advanceTimersByTime(1);
    const request: ControlRequest = {
      requestId,
      toolName: 'Bash',
      toolUseId: `tu-${requestId}`,
      input: {},
      suggestions: [],
    };
    return reduceChatThreadState(state, { type: 'permission.requested', requestId, request, options: [] });
  };
  const resolved = (requestId: string) =>
    reduceChatThreadState(three, { type: 'permission.resolved', requestId }).interactions.permissions;
  const three = ['r1', 'r2', 'r3'].reduce(ask, createChatThreadState('c'));
  const { r1, r2, r3 } = three.interactions.permissions;
  expect(r1!.askedAt).toBeLessThan(r2!.askedAt);
  expect(r2!.askedAt).toBeLessThan(r3!.askedAt);

  // A reconnect delivers the same request again.
  expect(ask(three, 'r1').interactions.permissions.r1!.askedAt).toBe(r1!.askedAt);

  expect(Object.values(resolved('r1'))).toEqual([r2, r3]);
  expect(resolved('r2')).toEqual({ r1, r3 });
  expect(resolved('ghost')).toEqual({ r1, r2, r3 });
});

it('a queue snapshot replaces the queue, keyed by uuid', () => {
  const ref = (uuid: string) => ({ uuid, content: `msg-${uuid}` }) as QueuedMessageRef;
  const snapshot = (state = createChatThreadState('c'), refs: QueuedMessageRef[]) =>
    reduceChatThreadState(state, { type: 'queued.snapshot', refs });
  const stale = snapshot(undefined, [ref('C')]);
  expect(snapshot(stale, [ref('A'), ref('B')]).interactions.queued).toEqual({ A: ref('A'), B: ref('B') });
  expect(snapshot(stale, []).interactions.queued).toEqual({});
});

it('adopts the daemon id of a chat created locally, once', () => {
  const adopted = { type: 'chat.id.adopted', chatId: 'chat-real-1' } as const;
  const after = reduceChatThreadState(createChatThreadState('__LOCALID_abc'), adopted);
  expect(after.chatId).toBe('chat-real-1');
  expect(reduceChatThreadState(after, adopted)).toBe(after);
});
