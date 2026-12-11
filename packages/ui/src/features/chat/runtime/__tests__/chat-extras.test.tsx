import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { isRunningFromState, useChatExtrasState } from '../chat-extras';

it('runs from the start of a turn until it stops, but not while a request waits on you', () => {
  const gate: ChatStateEvent = {
    type: 'permission.requested',
    requestId: 'r1',
    request: { requestId: 'r1', toolName: 'Bash', toolUseId: 'tu-1', input: {}, suggestions: [] },
    options: [],
  };
  let state = createChatThreadState('chat');
  expect(isRunningFromState(state)).toBe(false);
  const steps: [ChatStateEvent, boolean][] = [
    [{ type: 'run.started' }, true],
    [gate, false],
    [{ type: 'permission.resolved', requestId: 'r1' }, true],
    [{ type: 'run.cancelling' }, true],
    [{ type: 'run.stopped' }, false],
  ];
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
