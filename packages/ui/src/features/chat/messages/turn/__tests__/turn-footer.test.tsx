/** The footer sits on the message with the answer; what it offers is the turn's: Copy, Fork, its time (T1b). */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Activity } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useUiPrefs } from '@/store/ui-prefs';
import { useAdaptersStore } from '@/store/adapters';
import { assistant, bash, prompt, stamp, stamps, system, text, TurnFixture, user } from './fixtures';
import { show } from './transcript-harness';

const { fork, session, item } = vi.hoisted(() => ({
  fork: vi.fn(),
  // One object each: a selector that returned a new one would never settle.
  session: { adapterId: 'claude', vendorSessionId: 's', isRunning: false, hasPending: false },
  item: { id: 'chat', remoteId: 'chat' },
}));
vi.mock('@/features/sessions/use-fork-chat', () => ({ useForkChat: () => fork }));
vi.mock('@/features/sessions/view-model/chat-to-thread-custom', async (original) => ({
  ...(await original<object>()),
  activeSessionCustom: () => session,
}));
vi.mock('@assistant-ui/react', async (original) => {
  const aui = await original<typeof import('@assistant-ui/react')>();
  // The fixture's runtime has no thread list; only the chat's id is read from it here.
  const withChat = (state: object) =>
    new Proxy(state, {
      get: (target, key, receiver) => (key === 'threadListItem' ? item : Reflect.get(target, key, receiver)),
    });
  return {
    ...aui,
    useAuiState: ((select: (state: never) => unknown) =>
      aui.useAuiState((state) => select(withChat(state) as never))) as typeof aui.useAuiState,
  };
});
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue({ text: '', truncated: false }),
}));

beforeEach(() => {
  fork.mockReset();
  useUiPrefs.setState({ finishedWork: 'fold' });
  useAdaptersStore.setState({
    byId: { claude: { id: 'claude', name: 'Claude', capabilities: { planMode: true, fork: true } } },
  } as never);
});

const footerOf = (id: string) =>
  within(document.querySelector<HTMLElement>(`[data-testid="chat-assistant-message"][data-message-id="${id}"]`)!);
const compacted = system('compacted', { isCompacted: true, turn: stamp('u1', 'marker') });
/** The agent answered, then still ran something. */
const ended = [
  prompt('Go', 'u1', { facts: { durationMs: 134_000, costUsd: 0.25 } }),
  assistant([bash('a', 'ls'), text('All done')], 'a1', { stamps: stamps('u1', ['work', 'answer']) }),
  compacted,
  assistant([bash('b', 'git status')], 'a2', { stamps: stamps('u1', ['work']) }),
];

it('copies the whole answer of a finished turn, without its steps, and the viewer’s message as it is', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  const turn = (running: boolean) => [
    prompt('Hi there', 'u1'),
    assistant([text('Looking'), bash('b', 'ls'), text('First 🛠️ half.')], 'a1', {
      stamps: stamps('u1', ['work', 'work', 'answer']),
    }),
    compacted,
    assistant([text('Second half é.')], 'a2', { running, stamps: stamps('u1', ['answer']) }),
  ];
  const copies = () => screen.getAllByTestId('chat-message-copy');
  const view = show(turn(true));
  expect(copies()).toHaveLength(1);

  view.update(turn(false));
  // One footer and one time each, for the prompt and for the whole turn.
  expect(screen.getAllByTestId('chat-message-footer')).toHaveLength(2);
  expect(screen.getAllByTestId('chat-message-timestamp')).toHaveLength(2);
  const [own, reply] = copies();
  fireEvent.click(reply!);
  await waitFor(() => expect(reply).toHaveAttribute('data-copied', 'true'));
  fireEvent.click(own!);
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
  expect(writeText.mock.calls).toEqual([['First 🛠️ half.\n\nSecond half é.'], ['Hi there']]);
});

it('reads the whole answer aloud, stops, and offers it on the agent’s reply only', async () => {
  const spoken: string[] = [];
  const cancel = vi.fn();
  vi.stubGlobal('SpeechSynthesisUtterance', function (this: { text: string }, words: string) {
    this.text = words;
  });
  vi.stubGlobal('speechSynthesis', {
    speak: (one: { text: string }) => spoken.push(one.text),
    cancel,
    getVoices: () => [],
  });
  show([
    prompt('Go', 'u1'),
    assistant([bash('a', 'ls'), text('All **done**.')], 'a1', { stamps: stamps('u1', ['work', 'answer']) }),
  ]);
  expect(screen.queryByTestId('chat-message-read')).toBeNull();
  fireEvent.keyDown(footerOf('a1').getByTestId('chat-message-more'), { key: 'Enter' });
  await screen.findByTestId('chat-message-read');
  await act(async () => screen.getByTestId('chat-message-read').click());
  expect(spoken).toEqual(['All done.']);
  await act(async () => screen.getByTestId('chat-message-read-stop').click());
  expect(cancel).toHaveBeenCalled();
  expect(screen.queryByTestId('chat-message-read')).toBeNull();
  vi.unstubAllGlobals();
});

it('forks at the end of a turn, though it ends with a tool message, or before the message after all of it', () => {
  const view = show(ended);
  const forkTurn = () => footerOf('a1').getByTestId('chat-assistant-message-fork').click();
  forkTurn();
  view.update([...ended, user('More', 'u2'), assistant([text('Ok')], 'a3')]);
  forkTurn();
  expect(fork.mock.calls).toEqual([
    ['chat', undefined],
    ['chat', { fromMessageId: 'u2' }],
  ]);
});

it('offers no Fork between two turns the agent took on its own', () => {
  const own = (turnId: string) => ({ presentation: { turnId } });
  show([user('Go', 'u1'), assistant([text('Waiting')], 'a1', own('t1')), assistant([text('Back')], 'a2', own('t2'))]);
  expect(footerOf('a1').queryByTestId('chat-assistant-message-fork')).toBeNull();
  expect(footerOf('a2').getByTestId('chat-assistant-message-fork')).toBeVisible();
});

it('says what the turn took and cost, on focus, wherever in the turn it was recorded', async () => {
  show(ended);
  const time = footerOf('a1').getByTestId('chat-message-timestamp');
  expect(time).toHaveProperty('tabIndex', 0);
  expect(screen.queryByTestId('chat-message-time-detail')).toBeNull();
  act(() => time.focus());
  expect(await screen.findByTestId('chat-message-time-detail')).toHaveTextContent(/Took 2m 14s.*Cost \$0\.250/);
  expect(time).toHaveFocus();
});

it('announces a clipboard failure instead of leaving a stale success', async () => {
  const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  show(ended);
  const copy = footerOf('a1').getByTestId('chat-message-copy');
  fireEvent.click(copy);
  await waitFor(() => expect(footerOf('a1').getByRole('status')).toHaveTextContent('Copied'));
  fireEvent.click(copy);
  await waitFor(() => expect(footerOf('a1').getByRole('status')).toHaveTextContent('Copy failed'));
});

it('stops saying Copied in a chat that was left right after the copy and opened again', async () => {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  });
  const chat = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <TurnFixture rootId="left-after-copy" messages={ended} />
    </Activity>
  );
  const view = render(chat('visible'));
  const status = () => footerOf('a1').getAllByRole('status', { hidden: true })[0];
  fireEvent.click(footerOf('a1').getByTestId('chat-message-copy'));
  await waitFor(() => expect(status()).toHaveTextContent('Copied'));
  vi.useFakeTimers();
  try {
    view.rerender(chat('hidden'));
    view.rerender(chat('visible'));
    act(() => void vi.advanceTimersByTime(3000));
    expect(status()).toBeEmptyDOMElement();
  } finally {
    vi.useRealTimers();
  }
});
