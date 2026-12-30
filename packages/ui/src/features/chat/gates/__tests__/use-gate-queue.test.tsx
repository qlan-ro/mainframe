/**
 * useGateQueue (G5): every request waiting on the user, across the session's
 * own, its sub-agents' and its delegated tasks', the ones its turn waits on
 * first, each group oldest first.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { resetAdapters, seedAdapters } from '@/store/adapters';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

let mockMessages: readonly unknown[];
vi.mock('@assistant-ui/react', () => ({
  useAuiState: (select: (s: { thread: { messages: readonly unknown[] } }) => unknown) =>
    select({ thread: { messages: mockMessages } }),
}));
let mockExtras: unknown;
vi.mock('../../runtime/chat-extras', () => ({ useChatExtras: () => mockExtras }));

import { useDelegatedGates, type DelegatedGate } from '../delegated-gates-store';
import { useGateQueue } from '../use-gate-queue';

const entry = (id: string, askedAt: number, toolUseId = `tu-${id}`): ChatPermissionEntry => ({
  requestId: id,
  askedAt,
  request: { requestId: id, toolName: 'Bash', toolUseId, input: {}, suggestions: [] },
  options: [],
});

function setOwn(...permissions: ChatPermissionEntry[]) {
  const reply = vi.fn();
  mockExtras = {
    permissions: Object.fromEntries(permissions.map((p) => [p.requestId, p])),
    replyToPermission: reply,
    state: { chatId: 'chat-1', chatConfig: { adapterId: 'claude', permissionMode: 'acceptEdits' } },
  };
  return reply;
}

const message = (...content: object[]) => ({ id: 'm', role: 'assistant', content });
const call = (toolCallId: string, args: object = {}, ...inner: object[]) => ({
  type: 'tool-call',
  toolCallId,
  toolName: 'Task',
  args,
  messages: inner.length ? [message(...inner)] : undefined,
});

const queue = () => renderHook(() => useGateQueue()).result;

beforeEach(() => {
  mockMessages = [];
  mockExtras = undefined;
  useDelegatedGates.setState({ byTask: {} });
  resetAdapters();
});

it('is empty without a chat runtime, and while nothing waits', () => {
  const empty = { front: undefined, more: 0, waitingCalls: new Set() };
  expect(queue().current).toEqual(empty);

  mockMessages = [message(call('agent-1', {}, call('tu-r1')))];
  setOwn();
  expect(queue().current).toEqual({ ...empty, chatId: 'chat-1' });
});

it('fronts the session’s oldest request, with its adapter, mode and reply', () => {
  mockMessages = [message(call('agent-1', {}, call('tu-of-another-request')))];
  const reply = setOwn(entry('r3', 30), entry('r1', 10), entry('r2', 20));

  const { front, more, waitingCalls } = queue().current;

  expect(front).toMatchObject({
    key: 'chat-1:r1',
    chatId: 'chat-1',
    adapterId: 'claude',
    mode: 'acceptEdits',
    from: null,
  });
  expect(front!.entry.requestId).toBe('r1');
  expect(front!.reply).toBe(reply);
  expect(more).toBe(2);
  expect(waitingCalls.size).toBe(0);
});

it.each([
  [
    'its type, at its task',
    { subagent_type: 'reviewer', description: 'Review the diff' },
    'reviewer',
    'Review the diff',
  ],
  ['its task alone', { description: 'Review the diff' }, 'Review the diff', 'Review the diff'],
  ['its type alone', { subagent_type: 'reviewer' }, 'reviewer', 'reviewer'],
  ['neither', {}, 'Sub-agent', 'Sub-agent'],
])('names the sub-agent that asks by %s', (_by, args, name, title) => {
  // A sub-agent of its own asks: the row the user sees is still the session's Agent call.
  mockMessages = [message(call('agent-1', args, call('agent-inner', { description: 'Deeper' }, call('tu-r1'))))];
  setOwn(entry('r1', 10));

  const { front, waitingCalls } = queue().current;

  expect(front!.from).toMatchObject({ name, title });
  expect(waitingCalls).toEqual(new Set(['agent-1']));
  const rows = ['agent-1', 'agent-inner'].map((toolCallId) => ({ source: { messageId: 'm', toolCallId } }) as never);
  expect(rows.map(front!.from!.matches)).toEqual([true, false]);
});

it.each([
  ['a background agent', call('agent-1', { run_in_background: true }, call('tu-other')), 'own'],
  [
    'an agent whose call returned once it started',
    { ...call('agent-1', {}, call('tu-other')), result: 'Async agent launched successfully.' },
    'own',
  ],
  [
    'an agent a background agent started',
    call('agent-1', {}, call('agent-2', { run_in_background: true }, call('tu-other'))),
    'own',
  ],
  ['an agent the turn waits on', call('agent-1', {}, call('tu-other')), 'other'],
])('fronts the turn’s request over an older one of %s only when that one runs apart', (_of, agent, first) => {
  mockMessages = [message(agent, call('tu-own'))];
  setOwn(entry('other', 10, 'tu-other'), entry('own', 20, 'tu-own'));

  const { front, more } = queue().current;

  expect(front!.entry.requestId).toBe(first);
  expect(more).toBe(1);
});

it.each<[string, object, Partial<ChatPermissionEntry['request']>, string | undefined]>([
  ['asks from a turn that is not loaded', { hasMore: true }, {}, 'Sub-agent'],
  ['asks while the reader is in a window around a jump target', { hasMore: false, detached: {} }, {}, 'Sub-agent'],
  ['cannot be a sub-agent of an unloaded turn', { hasMore: false }, {}, undefined],
  ['is the plan of the session itself', { hasMore: true }, { toolName: 'ExitPlanMode' }, undefined],
  ['names no call of its own', { hasMore: true }, { toolUseId: 'other' }, undefined],
])('when whoever asks %s, the card says so', (_who, historyWindow, request, name) => {
  mockMessages = [message(call('tu-own'))];
  const other = entry('other', 10);
  setOwn({ ...other, request: { ...other.request, ...request } }, entry('own', 20));
  Object.assign((mockExtras as { state: object }).state, { historyWindow });

  const { front, waitingCalls } = queue().current;

  expect(front!.entry.requestId).toBe(name ? 'own' : 'other');
  expect(front!.from).toBeNull();
  expect(waitingCalls.size).toBe(0);
  setOwn({ ...other, request: { ...other.request, ...request } });
  Object.assign((mockExtras as { state: object }).state, { historyWindow });
  expect(queue().current.front!.from?.name).toBe(name);
});

it('a request without a tool call comes from no sub-agent', () => {
  mockMessages = [message(call('agent-1', {}, call('')))];
  setOwn(entry('r1', 10, ''));

  expect(queue().current.front!.from).toBeNull();
});

it('queues this chat’s delegated requests behind the turn’s own, and names the sub-agent', () => {
  const taskReply = vi.fn();
  const task: DelegatedGate = {
    parentChatId: 'chat-1',
    chatId: 'task-chat',
    taskId: 't2',
    topTaskId: 't1',
    title: 'Fix the build',
    parentTitle: undefined,
    adapterId: 'codex',
    mode: 'yolo',
    entries: [entry('task-r', 10)],
    reply: taskReply,
  };
  const elsewhere = { ...task, parentChatId: 'chat-2', entries: [entry('other', 1)] };
  useDelegatedGates.setState({ byTask: { a: task, b: elsewhere } });
  setOwn(entry('own', 20));
  expect(queue().current).toMatchObject({ front: { key: 'chat-1:own' }, more: 1 });

  setOwn();
  const result = queue();

  const { front, more } = result.current;
  expect(front).toMatchObject({
    key: 'task-chat:task-r',
    chatId: 'task-chat',
    adapterId: 'codex',
    mode: 'yolo',
    elsewhere: true,
  });
  expect(front!.reply).toBe(taskReply);
  expect(more).toBe(0);
  expect(front!.from).toMatchObject({ name: 'Sub-agent', title: 'Fix the build' });
  // Its row is the one of the task this chat started.
  const rows = ['t1', 't2'].map((taskId) => ({ delegated: { taskId } }) as never);
  expect(rows.map(front!.from!.matches)).toEqual([true, false]);

  const capabilities = { planMode: false };
  act(() => seedAdapters([{ id: 'codex', name: 'Codex', description: '', installed: true, models: [], capabilities }]));
  expect(result.current.front!.from!.name).toBe('Codex sub-agent');
});
