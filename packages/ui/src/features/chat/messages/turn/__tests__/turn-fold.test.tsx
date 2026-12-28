/**
 * How turns fold on the plain list.
 *
 * #521: a turn that ends while the reader reads above the tail stays open until they come back, so its fold does not
 * take away what they read and move them (the rig's `R-read-tail-still`: the browser clamped them by 39 px).
 *
 * #517: a folded turn's messages that draw nothing get no row. A Claude turn sends one message per model response, so
 * a large chat's folded turns held thousands of empty 1 px rows, and an older page mounted them all in one frame.
 */
import { act, fireEvent, screen } from '@testing-library/react';
import { beforeEach, expect, it, onTestFinished, vi } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { useUiPrefs } from '@/store/ui-prefs';
import { createFlag } from '../../../thread/scroll-owner-state';
import { assistant, bash, plainList, running, text, tool, user } from './fixtures';
import { show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));

/** Each turn with work, in order: open or folded. The running turn has no record and its steps are open. */
const opened = () =>
  Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="chat-work-toggle-"], [data-running-turn]')).map(
    (header) => header.dataset.runningTurn !== undefined || header.getAttribute('aria-expanded') === 'true',
  );

const asked = user('Go', 'u1');
const reads = Array.from({ length: 4 }, (_, index) => tool({ toolCallId: `read-${index}` }));
const firstRead = () => screen.queryByTestId('chat-row-read-0');

/** A plain list whose reader `pinned` says is at the tail. */
function reader() {
  const pinned = createFlag();
  pinned.set(true);
  return { pinned, scroll: { ...plainList(), isFollowing: () => pinned.get(), pinned } };
}

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold', showRunningSteps: true }));

it('keeps a turn that ends while the reader is above the tail as it was, until they come back', () => {
  const { scroll, pinned } = reader();
  const messages = [asked, assistant([...reads, text('Files checked.')], 'a1', { running: true })];
  const view = show(messages, { scroll });
  const read = firstRead();
  act(() => pinned.set(false));
  view.update(messages, { isRunning: false });
  expect(opened()).toEqual([true]);
  expect(firstRead()).toBe(read);
  expect(screen.queryByTestId('chat-step-group-read-0')).toBeNull();

  act(() => pinned.set(true));
  expect(opened()).toEqual([false]);
  expect(read).not.toBeInTheDocument();
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  expect(screen.getByTestId('chat-step-group-read-0-toggle')).toHaveAttribute('aria-expanded', 'false');
});

it('draws finished turns folded, never with their steps: on open, and in a page that lands above the reader', () => {
  const { scroll, pinned } = reader();
  const finished = (id: string) => [
    user('Before', `u-${id}`),
    assistant([bash(`${id}-1`, 'pwd'), bash(`${id}-2`, 'ls'), text('Here.')], id),
  ];
  // A step drawn and then folded away within the same render leaves only its removal behind.
  const watch = new MutationObserver(() => undefined);
  watch.observe(document.body, { childList: true, subtree: true });
  const foldedAway = () =>
    watch
      .takeRecords()
      .flatMap((record) => [...record.removedNodes])
      .filter((node) => node instanceof HTMLElement && node.dataset.workTurn);

  const recent = [...finished('seen'), asked, assistant([bash('b1', 'ls', running)], 'a1', { running: true })];
  const view = show(recent, { scroll });
  expect(opened()).toEqual([false, true]);
  expect(foldedAway()).toEqual([]);

  act(() => pinned.set(false));
  expect(opened()).toEqual([false, true]);
  view.update([...finished('older'), ...recent]);
  expect(opened()).toEqual([false, false, true]);
  expect(foldedAway()).toEqual([]);
  watch.disconnect();
});

it.each([true, false])(
  'keeps a running turn open with nothing to fold it by as prose and a background reply arrive, its steps drawn: %s',
  (enabled) => {
    useUiPrefs.setState({ showRunningSteps: enabled });
    const { scroll } = reader();
    const prose = assistant([...reads, text('Files checked.')], 'a1', { running: true });
    const reply = assistant([bash('b2', 'pwd'), text('Verified.')], 'a2', {
      custom: { hiddenPromptEvent: 'Task finished' },
      running: true,
    });
    const view = show([asked, assistant(reads, 'a1', { running: true })], { scroll });
    for (const messages of [
      [asked, prose],
      [asked, prose, reply],
    ]) {
      expect(opened()).toEqual([true]);
      view.update(messages);
      expect(Boolean(firstRead())).toBe(enabled);
    }
    expect(opened()).toEqual([true]);
    expect(screen.queryByTestId(/^chat-work-toggle-/)).toBeNull();
    expect(screen.getByTestId('chat-row-b2')).toBeVisible();

    view.update([asked, prose, reply], { isRunning: false });
    expect(opened()).toEqual([false]);
  },
);

/** One finished turn of one-call messages, then the answer; from message `late` on, half an hour later. */
const turn = (late = Infinity): ThreadMessage[] =>
  [
    asked,
    ...Array.from({ length: 3 }, (_, i) => assistant([bash(`b${i}`, `ls ${i}`)], `a${i}`)),
    assistant([text('Done.')], 'answer'),
  ].map((message, index) => ({
    ...message,
    createdAt: new Date(message.createdAt!.getTime() + (index >= late ? 31 * 60_000 : 0)),
  }));

it.each([
  ['only the messages that show something', turn(), true, ['a0', 'answer']],
  ['a message the transcript dates too', turn(2), true, ['a0', 'a1', 'answer']],
  ['every row on the virtualized list, which measures them', turn(), false, ['a0', 'a1', 'a2', 'answer']],
])('draws %s of a folded turn, and all of them once it is opened', (_what, messages, plain, drawn) => {
  show(messages, { scroll: plain ? plainList() : undefined });
  const rows = () => screen.getAllByTestId('chat-assistant-message').map((row) => row.dataset.messageId);
  expect(rows()).toEqual(drawn);
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  expect(rows()).toEqual(['a0', 'a1', 'a2', 'answer']);
});

it('holds no row of a turn that ran on screen once it folds, only the ones left open, and draws the rest again', () => {
  const agent = (id: string) => tool({ toolCallId: id, toolName: 'Task', args: { description: id, prompt: 'Look' } });
  const steps = [agent('one'), agent('two'), text('Checked.')];
  const view = show([asked, assistant(steps, 'a1', { running: true })], { scroll: plainList() });
  view.update([asked, assistant(steps, 'a1')]);
  const agents = () => screen.queryAllByTestId(/^chat-row-(one|two)$/).map((element) => element.dataset.testid);
  const record = () => screen.getByTestId(/^chat-work-toggle-/);
  expect(opened()).toEqual([false]);
  expect(agents()).toEqual([]);

  fireEvent.click(record());
  fireEvent.click(screen.getByTestId('chat-agent-batch-one-toggle'));
  expect(agents()).toEqual(['chat-row-one', 'chat-row-two']);
  fireEvent.click(screen.getByTestId('chat-row-two-toggle'));
  const body = screen.getByTestId('chat-row-two-body');
  fireEvent.click(record());
  expect(agents()).toEqual(['chat-row-two']);
  expect(body).not.toBeVisible();
  fireEvent.click(record());
  expect(agents()).toEqual(['chat-row-one', 'chat-row-two']);
  expect(screen.getByTestId('chat-row-two-body')).toBe(body);
  expect(body).toBeVisible();
});

it('still says how long a thought took after its turn folded and opened again', () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  onTestFinished(() => void vi.useRealTimers());
  const thought = { type: 'reasoning', text: 'Check the managers first.' } as const;
  const view = show([asked, assistant([thought], 'a1', { running: true })], { scroll: plainList() });
  vi.setSystemTime(Date.now() + 12_000);
  view.update([asked, assistant([thought, bash('b', 'ls', running)], 'a1', { running: true })]);
  view.update([asked, assistant([thought, bash('b', 'ls'), text('Checked.')], 'a1')]);
  expect(opened()).toEqual([false]);
  fireEvent.click(screen.getByTestId(/^chat-work-toggle-/));
  expect(screen.getByTestId(/^chat-thought-.*-toggle$/)).toHaveTextContent('Thought12s');
});
