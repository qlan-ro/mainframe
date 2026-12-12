/** The chat column keeps its chat's turns across a switch (todo #491), while they are still what it would draw. */
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import { act, render, renderHook } from '@testing-library/react';
import { PanelColumnContext } from '@/features/session-panel/panel-control-store';
import { useUiPrefs } from '@/store/ui-prefs';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import type { AcpChatController } from '../../../controller/acp-chat-controller';
import { buildChatExtras } from '../../../runtime/chat-extras';
import {
  createChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { assistant, bash, scope, text, user } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import type { TurnScope } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { releaseTranscriptViewModels, transcriptViewModels, useTranscriptTurns } from '../use-transcript-turns';
import { TurnFixture, prompt } from './fixtures';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({ listBackgroundTasks: vi.fn().mockResolvedValue([]) }));

const windowAt = (floorItemId: string) =>
  ({ historyWindow: { hasMore: true, loading: false, floorItemId } }) as Partial<ChatThreadState>;

/** Just what the cache reads of a controller: its window, and a way to hear it change. */
function fakeController() {
  let state = { ...windowAt('u5'), windowMessages: null } as ChatThreadState;
  const listeners = new Set<() => void>();
  const subscribeState = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const controller = { getState: () => state, subscribeState } as unknown as AcpChatController;
  const set = (next: Partial<ChatThreadState>) => {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  };
  return { controller, set, listeners };
}

const ROOT = scope({ rootThreadId: 'chat-1' });
const TAIL: TranscriptMessage[] = [user('u5', 'latest'), assistant('a5', [bash('ls'), text('Latest reply')])];
const OLDER = [user('u4', 'older'), assistant('a4', [text('Older reply')]), ...TAIL];

let fake: ReturnType<typeof fakeController>;
const mount = (scoped: TurnScope = ROOT) =>
  renderHook(({ list, scoped }) => useTranscriptTurns(list, scoped, () => fake.controller), {
    initialProps: { list: TAIL, scoped },
    wrapper: ({ children }) => <PanelColumnContext.Provider value="main">{children}</PanelColumnContext.Provider>,
  });

beforeEach(() => {
  fake = fakeController();
  useUiPrefs.setState({ finishedWork: 'fold' });
});
afterEach(() => releaseTranscriptViewModels(fake.controller));

it.each<[string, boolean, () => void]>([
  ['nothing happened', true, () => {}],
  // A resume on the way back hands over the same window in a new history object.
  ['it resumed with the same window', true, () => fake.set(windowAt('u5'))],
  ['an older page landed', false, () => fake.set(windowAt('u4'))],
  ['the window was trimmed', false, () => fake.set(windowAt('u6'))],
  ['a jump window opened', false, () => fake.set({ windowMessages: [] })],
  ['a display setting changed', false, () => useUiPrefs.setState({ finishedWork: 'open' })],
])('when %s while the chat was off screen, its model is kept: %s', (_what, kept, happen) => {
  const first = mount();
  const model = first.result.current;
  first.unmount();
  expect([transcriptViewModels.size, fake.listeners.size]).toEqual([1, 1]);
  act(happen);
  expect([transcriptViewModels.size, fake.listeners.size]).toEqual(kept ? [1, 1] : [0, 0]);
  const again = mount();
  expect(again.result.current === model).toBe(kept);
  // The rows are built from the messages the chat has now.
  again.rerender({ list: OLDER, scoped: ROOT });
  expect([...again.result.current.slices.keys()]).toEqual(['a4', 'a5']);
  again.unmount();
});

const pending = (...ids: string[]) => ({ pendingToolIds: new Set(ids) });
it.each<[string, boolean, Partial<TurnScope>, Partial<TurnScope>]>([
  ['a pending permission', false, {}, pending('ls-call')],
  ['the run it began after', false, {}, { runAfter: 'u5' }],
  ['whether its work can still be going', false, {}, { live: false }],
  ['whether the chat runs', false, {}, { isRunning: true }],
  ['the order of the same pending calls', true, pending('b', 'a'), pending('a', 'b')],
])('on a change of %s, the model of the same window is kept: %s', (_what, kept, from, to) => {
  const view = mount({ ...ROOT, ...from });
  const model = view.result.current;
  view.rerender({ list: TAIL, scoped: { ...ROOT, ...to } });
  expect(view.result.current === model).toBe(kept);
  view.unmount();
});

it.each([
  ['kept from the chat column', 'main', 1],
  ['not kept from a view beside it', null, 0],
] as const)('the transcript’s turns are %s', (_where, column, kept) => {
  vi.spyOn(chatControllerRegistry, 'get').mockImplementation((id) => (id === 'chat-1' ? fake.controller : undefined));
  onTestFinished(() => void vi.restoreAllMocks());
  const extras = buildChatExtras(fake.controller, 31415, createChatThreadState('chat-1'));
  render(
    <PanelColumnContext.Provider value={column}>
      <TurnFixture rootId={`cache-${column}`} messages={[prompt('Hi')]} extras={extras} />
    </PanelColumnContext.Provider>,
  ).unmount();
  expect(transcriptViewModels.size).toBe(kept);
});
