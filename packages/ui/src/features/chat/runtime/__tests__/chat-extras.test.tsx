import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { isRunningFromState, useChatExtrasState } from '../chat-extras';

const gate: ChatStateEvent = {
  type: 'permission.requested',
  requestId: 'r1',
  request: { requestId: 'r1', toolName: 'Bash', toolUseId: 'tu-1', input: {}, suggestions: [] },
  options: [],
};
const START: ChatStateEvent = { type: 'run.started' };
const WAIT: ChatStateEvent = { type: 'run.started', waiting: true };
const SEND: ChatStateEvent = { type: 'run.started', optimistic: true };

it.each<[string, [ChatStateEvent, boolean][]]>([
  [
    'runs from the start of a turn until it stops, but not while the turn waits on you',
    [
      [START, true],
      [gate, true],
      [WAIT, false],
      [{ type: 'permission.resolved', requestId: 'r1' }, false],
      [START, true],
      [{ type: 'run.cancelling' }, true],
      [{ type: 'run.stopped' }, false],
    ],
  ],
  [
    'keeps running while only background work asks you',
    [
      [START, true],
      [gate, true],
      [SEND, true],
    ],
  ],
  [
    'keeps waiting on you through a send of yours',
    [
      [WAIT, false],
      [gate, false],
      [SEND, false],
      [START, true],
    ],
  ],
])('%s', (_name, steps) => {
  let state = createChatThreadState('chat');
  expect(isRunningFromState(state)).toBe(false);
  for (const [event, expected] of steps) {
    state = reduceChatThreadState(state, event);
    expect(isRunningFromState(state), event.type).toBe(expected);
  }
});

it('holds its snapshot while only the transcript or a repeated total moves, and adopts any other change', () => {
  const usage = { type: 'context.usage', percentage: 50, totalTokens: 5, maxTokens: 10 } as const;
  const messages = [{ id: 'a1', role: 'assistant' as const, content: [{ type: 'text' as const, text: 'hi' }] }];
  let state = createChatThreadState('chat');
  const { result, rerender } = renderHook(() => useChatExtrasState(state));
  expect(result.current).toBe(state);
  const steps: [ChatStateEvent, 'held' | 'adopted'][] = [
    [{ type: 'transcript.updated', messages }, 'held'],
    [{ type: 'run.started' }, 'adopted'],
    [usage, 'adopted'],
    [{ ...usage }, 'held'],
  ];
  for (const [event, outcome] of steps) {
    const held = result.current;
    state = reduceChatThreadState(state, event);
    rerender();
    expect(result.current, event.type).toBe(outcome === 'held' ? held : state);
  }
});
