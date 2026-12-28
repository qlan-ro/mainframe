/** Readers of the chat's live transcript, over a real thread state, projection and assistant-ui runtime. */
import { act, render, screen } from '@testing-library/react';
import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import {
  AssistantRuntimeProvider,
  useAuiState,
  useExternalStoreRuntime,
  type ThreadMessage,
} from '@assistant-ui/react';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../controller/acp-chat-controller';
import { TranscriptProjector } from '../../controller/transcript-projector';
import { toAuiMessages } from '../../view-model/aui-bridge';
import { buildChatExtras } from '../chat-extras';

const store = vi.hoisted(() => ({ controller: undefined as unknown }));
vi.mock('@/features/sessions/runtime/chat-controller-registry', () => ({
  chatControllerRegistry: { subscribe: () => () => undefined, get: () => store.controller },
}));
import { useLiveMessages } from '../use-live-messages';
import { useGateQueue } from '../../gates/use-gate-queue';
import { useTaskResult } from '../../orchestration/use-task-result';

let state: ChatThreadState;
const listeners = new Set<() => void>();
const chat = {
  getState: () => state,
  subscribeState(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
const dispatch = (event: ChatStateEvent) =>
  act(() => {
    state = reduceChatThreadState(state, event);
    listeners.forEach((listener) => listener());
  });
const text = (id: string, body = id): TranscriptMessageLike => ({
  id,
  role: 'assistant',
  content: [{ type: 'text', text: body }],
});
const live = (...messages: TranscriptMessageLike[]) => dispatch({ type: 'transcript.updated', messages });
/** Shows a window around a jump target in place of the live tail, or the tail again. */
const jumpTo = (...ids: string[]) =>
  dispatch({ type: 'window.updated', messages: ids.length ? ids.map((id) => text(id)) : null });

const noController = new Proxy({}, { get: () => async () => undefined }) as unknown as AcpChatController;
function Runtime({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(chat.subscribeState, chat.getState);
  const projector = useMemo(() => new TranscriptProjector(), []);
  const messages = useMemo<readonly ThreadMessage[]>(
    () => toAuiMessages(projector.projectMessages(state, state.windowMessages ?? state.messages)),
    // Only the transcript decides the thread's messages.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projector, state.messages, state.windowMessages],
  );
  const extras = useMemo(() => buildChatExtras(noController, 0, createChatThreadState('chat')), []);
  const runtime = useExternalStoreRuntime<ThreadMessage>({ messages, isRunning: false, extras, onNew: async () => {} });
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

const renders = { task: 0, gate: 0, count: 0 };
function Task() {
  renders.task++;
  useTaskResult('no-such-task');
  return null;
}
function Gate() {
  renders.gate++;
  useGateQueue();
  return null;
}
function Count() {
  renders.count++;
  return <span data-testid="count">{useLiveMessages((messages) => messages.length)}</span>;
}
/** What the projection adds to the messages: statuses, and sends under way. */
function Shape() {
  const shape = useLiveMessages((messages) =>
    messages.map((m) => (m.role === 'assistant' ? (m.status?.type ?? 'none') : `user:${m.id}`)).join(' '),
  );
  return <span data-testid="shape">{shape}</span>;
}
/** The last message of the thread itself, which shows the jump window. */
function Last() {
  const last = useAuiState((s) => {
    const content = s.thread.messages[s.thread.messages.length - 1]?.content[0];
    return content?.type === 'text' ? content.text : '';
  });
  return <span data-testid="last">{last}</span>;
}
const shows = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => {
  store.controller = chat;
  state = createChatThreadState('chat');
  listeners.clear();
  live(text('m1'));
});

it('re-renders no reader whose answer stands while the chat streams, at the tail or away from it', () => {
  render(
    <Runtime>
      <Task />
      <Gate />
      <Last />
    </Runtime>,
  );
  const stream = () => {
    Object.assign(renders, { task: 0, gate: 0 });
    for (let frame = 1; frame <= 8; frame++) live(text('m1', `streamed ${frame}`));
    expect(renders).toMatchObject({ task: 0, gate: 0 });
  };
  stream();
  expect(shows('last')).toBe('streamed 8');

  jumpTo('a jump window');
  const project = vi.spyOn(TranscriptProjector.prototype, 'projectMessages');
  stream();
  expect(shows('last')).toBe('a jump window');
  // Once a frame for the thread, and once for all the readers.
  expect(project.mock.calls.length).toBeLessThanOrEqual(2 * 8);
  project.mockRestore();

  jumpTo();
  stream();
  expect(shows('last')).toBe('streamed 8');
});

it('reads the live messages away from the tail, rendering once for each that changes the answer', () => {
  render(
    <Runtime>
      <Count />
      <Last />
    </Runtime>,
  );
  expect(shows('count')).toBe('1');
  jumpTo('a jump window');
  renders.count = 0;
  jumpTo('another', 'and more');
  jumpTo('a third');
  live(text('m1', 'longer'));
  expect([shows('last'), shows('count'), renders.count]).toEqual(['a third', '1', 0]);
  live(text('m1'), text('m2'));
  live(text('m1'), text('m2', 'longer'));
  expect([shows('last'), shows('count'), renders.count]).toEqual(['a third', '2', 1]);

  jumpTo();
  expect(shows('count')).toBe('2');
  live(text('m1'), text('m2'), text('m3'));
  expect(shows('count')).toBe('3');
});

it('sees a run start and a pending send away from the tail, though no message changed', () => {
  render(
    <Runtime>
      <Shape />
    </Runtime>,
  );
  jumpTo('a jump window');
  expect(shows('shape')).toBe('complete');
  dispatch({ type: 'run.started' });
  expect(shows('shape')).toBe('running');
  dispatch({
    type: 'local.message.queued',
    pending: { clientId: 'c1', chatId: 'chat', text: 'hello', createdAt: 1, status: 'pending' },
  });
  expect(shows('shape')).toMatch(/^running user:/);
});

it('drops the live projection with its last reader, and projects again for one that comes back', () => {
  const app = (reading: boolean) => <Runtime>{reading && <Count />}</Runtime>;
  const { rerender } = render(app(true));
  jumpTo('a jump window');
  const project = vi.spyOn(TranscriptProjector.prototype, 'projectMessages');
  rerender(app(true));
  expect(project).not.toHaveBeenCalled();
  rerender(app(false));
  rerender(app(true));
  expect(project).toHaveBeenCalled();
  expect(shows('count')).toBe('1');
  project.mockRestore();
});
