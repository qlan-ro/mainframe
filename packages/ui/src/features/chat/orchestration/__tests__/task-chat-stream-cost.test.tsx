/**
 * What a delegated child's stream costs its parent's transcript (#555): the
 * real `useTaskChat` subscribed through the controller registry (faked at
 * that boundary, as `use-task-chat.test.tsx` does) under a parent that hosts
 * the delegated row. Collapsed is today's row: nothing subscribes the child.
 * Expanded mounts `TaskChatSteps`, which subscribes it. The daemon side of
 * the same workload is `hub_tests_delegated_stream_tests.rs`.
 */
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { Profiler } from 'react';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { TurnFixture } from '../../messages/turn/__tests__/fixtures';

class FakeController {
  state: ChatThreadState = createChatThreadState('kid');
  readonly listeners = new Set<() => void>();
  holdActive = vi.fn(() => () => {});
  subscribeLive = vi.fn(() => () => {});
  liveHistory = { hasMore: false };
  loadEarlierLive = vi.fn(async () => true);
  getState = () => this.state;
  subscribeState = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  set(state: ChatThreadState) {
    this.state = state;
    this.listeners.forEach((fn) => fn());
  }
}

const controller = vi.hoisted(() => ({ current: null as FakeController | null }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { getOrCreate: () => controller.current },
}));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn(async () => []) }));
vi.mock('@/features/workspace-chat/OwnFiles', () => ({
  OwnFiles: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { TaskChatSteps } from '../TaskChatSteps';

const UPDATES = 50;
const results: string[] = [];

function reply(text: string): TranscriptMessageLike {
  return {
    id: 'stream',
    role: 'assistant',
    createdAt: new Date(1),
    content: [{ type: 'text', text }],
    status: { type: 'running' },
  };
}

beforeEach(() => {
  controller.current = new FakeController();
});

afterAll(() => {
  // The table the PR quotes.
  process.stdout.write(`${['| row | parent renders | row commits | child updates |', ...results].join('\n')}\n`);
});

function measure(expanded: boolean) {
  const parentRendered = vi.fn();
  const rowCommitted = vi.fn();
  function Parent() {
    parentRendered();
    return (
      <DaemonPortProvider port={31415}>
        <TurnFixture rootId="stream-cost" messages={[]}>
          <Profiler id="row" onRender={rowCommitted}>
            {expanded ? (
              <TaskChatSteps chatId="kid" taskId="task_kid" messageId="parent" toolCallId="tu-1" outcome="going" />
            ) : (
              <span>Delegated · running</span>
            )}
          </Profiler>
        </TurnFixture>
      </DaemonPortProvider>
    );
  }
  const view = render(<Parent />);
  const fake = controller.current!;
  const parentBefore = parentRendered.mock.calls.length;
  const rowBefore = rowCommitted.mock.calls.length;
  let text = 'W';
  for (let update = 0; update < UPDATES; update++) {
    text += 'ork';
    act(() => fake.set({ ...fake.state, messages: [reply(text)] }));
  }
  const parent = parentRendered.mock.calls.length - parentBefore;
  const row = rowCommitted.mock.calls.length - rowBefore;
  results.push(`| ${expanded ? 'expanded' : 'collapsed'} | ${parent} | ${row} | ${UPDATES} |`);
  const streamed = view.queryByTestId('chat-step-text') != null;
  return { parent, row, subscribed: fake.subscribeLive.mock.calls.length, streamed };
}

it('a collapsed row subscribes nothing and renders nothing for the child stream', () => {
  const cost = measure(false);
  expect(cost.subscribed).toBe(0);
  expect(cost.parent).toBe(0);
  expect(cost.row).toBe(0);
  expect(cost.streamed).toBe(false);
});

it('an expanded row subscribes the child and re-renders only itself for each update', () => {
  const cost = measure(true);
  expect(cost.subscribed).toBe(1);
  expect(cost.parent).toBe(0);
  expect(cost.row).toBeGreaterThanOrEqual(UPDATES);
  // Measured: two commits per update (the step and its streaming text) and
  // one as the stream settles.
  expect(cost.row).toBeLessThanOrEqual(UPDATES * 2 + 1);
  // The streamed reply reached the row as a running text step.
  expect(cost.streamed).toBe(true);
});
