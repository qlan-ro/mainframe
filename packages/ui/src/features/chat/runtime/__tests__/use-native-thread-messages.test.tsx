import { renderHook } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ExportedMessageRepository } from '@assistant-ui/react';
import type {
  TranscriptMessageLike,
  TranscriptMessageStatus,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { normalizeRepository, toAuiLikes } from '../../view-model/aui-bridge';
import { projectChatThreadRepository } from '../../controller/project-messages';
import { useNativeThreadMessages } from '../use-native-thread-messages';

const assistant = (id = 'answer', over: Partial<TranscriptMessageLike> = {}): TranscriptMessageLike => ({
  id,
  role: 'assistant',
  createdAt: new Date(0),
  content: [{ type: 'text', text: id }],
  ...over,
});
const ack: TranscriptMessageLike = { id: 'ack', role: 'user', createdAt: new Date(1), content: 'next' };
const notice: TranscriptMessageLike = { id: 'notice', role: 'system', createdAt: new Date(2), content: 'notice' };
const stateFor = (messages: TranscriptMessageLike[], over: Partial<ChatThreadState> = {}): ChatThreadState => ({
  ...createChatThreadState('chat'),
  messages,
  ...over,
});

const IDLE = { type: 'complete', reason: 'unknown' } as const;
const RUNNING = { type: 'running' } as const;
// `authoritative`: the daemon says which item streams, so a run says nothing of the ones it left out.
it.each<[run: string, authoritative: boolean, own: TranscriptMessageStatus | undefined, TranscriptMessageStatus]>([
  ['idle', false, undefined, IDLE],
  ['idle', true, undefined, IDLE],
  ['running', false, undefined, RUNNING],
  ['running', true, undefined, IDLE],
  ['cancelling', false, undefined, RUNNING],
  ['cancelling', true, undefined, IDLE],
  ['running', false, RUNNING, RUNNING],
  ['idle', true, RUNNING, RUNNING],
  ['idle', true, { type: 'complete', reason: 'stop' }, { type: 'complete', reason: 'stop' }],
  ['idle', true, { type: 'incomplete', reason: 'cancelled' }, { type: 'incomplete', reason: 'cancelled' }],
])(
  'while %s (authoritative: %s), an answer with the status %j has %j, as in the main thread',
  (run, authoritative, own, status) => {
    const answer = Object.freeze(assistant('answer', own && { status: own }));
    const state = stateFor([answer, ack, notice], {
      runState: { type: run } as ChatThreadState['runState'],
      authoritativeItemStreaming: authoritative,
    });
    const { result } = renderHook(() => useNativeThreadMessages(state));
    expect(result.current).toMatchObject(projectChatThreadRepository(state).messages.map(({ message }) => message));
    const [message, ...others] = result.current;
    expect(message).toMatchObject({ status, createdAt: answer.createdAt, metadata: { custom: {}, steps: [] } });
    expect(others.map(({ id }) => id)).toEqual(['ack', 'notice']);
    expect(others[0]).toMatchObject({ attachments: [], metadata: { custom: {} } });
    for (const other of others) expect(other).not.toHaveProperty('status');
  },
);

it('keeps a message’s converted object while its source stands, wherever it moves, and converts a replacement', () => {
  const history = assistant('history');
  const active = assistant('active');
  const grown = assistant('active', { content: [{ type: 'text', text: 'active grows' }] });
  const replacement = assistant('history', { content: [{ type: 'text', text: 'replacement' }] });
  const { result, rerender } = renderHook(
    ({ messages }) => useNativeThreadMessages(stateFor(messages, { authoritativeItemStreaming: true })),
    { initialProps: { messages: [history, active] } },
  );
  const original = result.current[0]!;
  rerender({ messages: [history, grown] });
  expect(result.current[0]).toBe(original);
  expect(result.current[1]!.content).toEqual(grown.content);
  rerender({ messages: [grown, history] });
  expect(result.current[1]).toBe(original);
  rerender({ messages: [grown] });
  expect(result.current.map(({ id }) => id)).toEqual(['active']);
  rerender({ messages: [replacement] });
  expect(result.current[0]!.content).toEqual(replacement.content);
});

it('lists the steered and the pending user messages after the transcript, in that order', () => {
  const base = stateFor([assistant()]);
  const state: ChatThreadState = {
    ...base,
    pendingUserMessages: {
      pending: { clientId: 'pending', chatId: 'chat', text: 'pending', createdAt: 3, status: 'pending' },
    },
    interactions: {
      ...base.interactions,
      queued: {
        queued: {
          messageId: 'queued',
          chatId: 'chat',
          uuid: 'queued',
          content: 'queued',
          steered: true,
          timestamp: new Date(2).toISOString(),
        },
      },
    },
  };
  const { result } = renderHook(() => useNativeThreadMessages(state));
  expect(result.current.map(({ id, role }) => [id, role])).toEqual([
    ['answer', 'assistant'],
    ['queued', 'user'],
    ['local:pending', 'user'],
  ]);
  for (const message of result.current.slice(1)) expect(message).not.toHaveProperty('status');
});

it('normalizes as assistant-ui does, with the sources of the parts it kept, and leaves the source alone', () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const partSources = Object.fromEntries(
    [0, 1, 2, 3].map((index) => [index, [{ sourceMessageId: `source-${index}` }]]),
  );
  const source = assistant('answer', {
    status: { type: 'complete', reason: 'stop' },
    content: [
      { type: 'image', image: 'invalid-image' },
      { type: 'reasoning', text: ' ' },
      {
        type: 'tool-call',
        toolCallId: 'read',
        toolName: 'Read',
        args: { file_path: 'a.ts' },
        argsText: '{"file_path":"a.ts"}',
        result: 'content',
        providerMetadata: { mainframe: { acpStatus: 'completed' } },
      },
      { type: 'text', text: 'Done', status: { type: 'complete' } },
    ],
    metadata: { custom: { unrelated: 'retained', mainframe: { cost: 0.01, partSources } } },
  });
  const before = JSON.stringify(source);
  const result = normalizeRepository([source, ack]);
  const native = ExportedMessageRepository.fromArray(toAuiLikes([source, ack]));
  expect(result.messages.map(({ parentId }) => parentId)).toEqual(native.messages.map(({ parentId }) => parentId));
  expect(result.headId).toBe(native.headId);
  const { message } = result.messages[0]!;
  expect(message.content).toEqual(native.messages[0]!.message.content);
  expect(message.content).toMatchObject([
    {
      type: 'tool-call',
      toolCallId: 'read',
      result: 'content',
      providerMetadata: { mainframe: { acpStatus: 'completed' } },
    },
    { type: 'text', text: 'Done', status: { type: 'complete' } },
  ]);
  expect(message.status).toBe(source.status);
  expect(message.metadata.custom).toEqual({
    unrelated: 'retained',
    mainframe: { cost: 0.01, partSources: { 0: partSources[2], 1: partSources[3] } },
  });
  expect(JSON.stringify(source)).toBe(before);
  warning.mockRestore();
});
