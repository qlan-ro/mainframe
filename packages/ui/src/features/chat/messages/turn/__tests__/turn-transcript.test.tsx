/** The work row: how a turn folds under its record, what the record says, and what keeps a turn open. */
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ToolCallMessagePart } from '@assistant-ui/react';
import type { TurnFacts, TurnItemMeta } from '@qlan-ro/mainframe-types';
import { useUiPrefs } from '@/store/ui-prefs';
import {
  assistant,
  bash,
  denied,
  failed,
  plainList,
  prompt,
  running,
  stamp,
  stamps,
  system,
  text,
  tool,
  user,
} from './fixtures';
import { header, isOpen, row, show } from './transcript-harness';

vi.mock('../../AssistantForkAction', () => ({ AssistantForkAction: () => null }));
vi.mock('@/lib/api/background-tasks', () => ({
  listBackgroundTasks: vi.fn().mockResolvedValue([]),
  readBackgroundTaskOutput: vi.fn().mockResolvedValue(''),
}));

beforeEach(() => useUiPrefs.setState({ finishedWork: 'fold' }));

it('folds an ended turn under one record, a compaction in it or not, and keeps its answer', () => {
  const thought = { type: 'reasoning', text: 'Check the managers first.' } as const;
  show([
    prompt('Hi', 'user', { facts: { durationMs: 134_000 } }),
    assistant([thought, bash('b', 'ls'), text('Looking at **the title**')], 'a1', {
      stamps: stamps('user', ['work', 'work', 'work']),
    }),
    system('s', { isCompacted: true, turn: stamp('user', 'marker') }),
    assistant([tool(), text('All done')], 'a2', { stamps: stamps('user', ['work', 'answer']) }),
    prompt('Thanks', 'u2'),
    assistant([text('Welcome')], 'a3', { stamps: stamps('u2', ['answer']) }),
  ]);
  // A plain reply has no record.
  expect(screen.getAllByTestId(/^chat-work-header-/)).toHaveLength(1);
  expect(header()).toHaveAccessibleName('Worked for 2m 14s');
  expect(isOpen()).toBe(false);
  expect(row('b')).toBeNull();
  expect(screen.queryByTestId('chat-step-text')).toBeNull();
  expect(screen.getByText('All done')).toBeVisible();

  fireEvent.click(header());
  expect(row('b')).toBeVisible();
  expect(row('read-a')).toBeVisible();
  const words = screen.getByTestId('chat-step-text');
  expect(words).toHaveClass('mf-prose', 'mf-tr-answer');
  expect(within(words).getByText('the title').tagName).toBe('STRONG');
  // A thought is a row of its own, collapsed until the viewer opens it. The attributes size both rows on touch screens.
  const toggle = screen.getByTestId('chat-thought-a1-0-toggle');
  expect(toggle).toHaveAccessibleName(/^Thought/);
  expect(toggle.parentElement).toHaveAttribute('data-transcript-row-line');
  expect(header().parentElement).toHaveAttribute('data-transcript-work-line');
  expect(screen.queryByText(thought.text)).toBeNull();
  fireEvent.click(toggle);
  expect(screen.getByText(thought.text)).toBeVisible();

  fireEvent.click(header());
  expect(row('b')).toBeNull();
});

type Standing = { says: string; shows?: string; state: string; tone?: string; open?: true };
it.each<[string, TurnFacts['end'], Partial<ToolCallMessagePart>, TurnItemMeta['outcome'], Standing]>([
  ['finished', 'finished', {}, undefined, { says: 'Finished: Worked', shows: 'Worked', state: 'finished' }],
  ['stopped', 'stopped', {}, undefined, { says: 'Stopped: Worked', state: 'stopped', tone: 'stopped' }],
  ['errored', 'error', {}, undefined, { says: 'Ended on an error: Worked', shows: 'Worked', state: 'error' }],
  ['ended as nobody says', undefined, {}, undefined, { says: 'Worked', state: 'neutral' }],
  [
    'lost a step',
    undefined,
    { result: undefined, providerMetadata: {} },
    undefined,
    { says: 'Worked', state: 'neutral', open: true },
  ],
  ['went on over a failure', undefined, failed, 'failed', { says: 'Worked', state: 'neutral' }],
  [
    'was stopped after a failure',
    'stopped',
    failed,
    'failed',
    { says: 'Stopped: Worked, 1 command failed', state: 'stopped', tone: 'stopped' },
  ],
])('says how a turn that %s stands', (_what, end, step, outcome, { says, shows = says, state, tone, open }) => {
  show([
    prompt('Hi', 'user', { facts: { end } }),
    assistant([bash('b', 'ls', step), text('Done')], 'a', {
      stamps: [stamp('user', 'work', { outcome }), stamp('user', 'answer')],
    }),
  ]);
  expect(header()).toHaveAccessibleName(says);
  expect(header().textContent).toBe(shows);
  expect(header().closest('[data-work-state]')).toHaveAttribute('data-work-state', state);
  expect(header().querySelector('[data-slot="trace-line"]')!.getAttribute('data-status')).toBe(tone ?? null);
  expect(isOpen()).toBe(open ?? false);
});

it('waits on the viewer in the warning tone and still counts a command that failed before', () => {
  // The earlier turn holds a request on the viewer; a newer one runs below it.
  const asked = bash('gate', 'rm -rf build', running);
  show(
    [
      prompt('Hi', 'u1'),
      assistant([bash('bad', 'vitest', failed), asked], 'a1', {
        stamps: [stamp('u1', 'work', { outcome: 'failed' }), stamp('u1', 'work')],
      }),
      prompt('And then', 'u2'),
      assistant([text('On it')], 'a2', { running: true }),
    ],
    { isRunning: true, pending: ['gate'] },
  );
  const toggle = screen.getByTestId(/^chat-work-toggle-.*a1/);
  expect(toggle).toHaveAccessibleName('Waiting on you, 1 command failed');
  expect(toggle.textContent).toBe('Waiting on you, 1 command failed');
  expect(toggle.querySelector('[data-slot="trace-line"]')).toHaveAttribute('data-status', 'warn');
});

it.each([
  ['a command', bash('b', 'pnpm lint', failed), 'chat-bash-output', 'boom'],
  [
    'an artifact',
    tool({ toolCallId: 'b', toolName: 'Artifact', args: { title: 'Plan' }, ...failed, result: 'Denied' }),
    'artifact-card-result',
    'Denied',
  ],
])(
  'opens %s that failed last by itself, and keeps it mounted as it was while the record folds',
  async (_what, step, body, says) => {
    show([user('Hi'), assistant([step, text('Hm')])], { scroll: plainList() });
    expect(isOpen()).toBe(true);
    const output = await screen.findByTestId(body);
    expect(output).toHaveTextContent(says);
    fireEvent.click(header());
    expect(output).toBeInTheDocument();
    expect(output).not.toBeVisible();
    fireEvent.click(header());
    expect(output).toBeVisible();
  },
);

it.each<[string, ToolCallMessagePart[], TurnItemMeta['outcome'], string]>([
  ['a failure a retry made good', [bash('a', 'vitest', failed), bash('b', 'vitest')], 'retried', '1 failed'],
  // #563: the daemon stamps no outcome on a refused call.
  ['a step the viewer denied', [bash('a', 'node --version'), bash('b', 'rm -rf build', denied)], undefined, '1 denied'],
])('leaves the run of %s closed, and only its row counts it', (_what, steps, outcome, count) => {
  show([
    prompt('Hi'),
    assistant([...steps, text('Fine.')], 'a', {
      stamps: [stamp('user', 'work', { outcome }), stamp('user', 'work'), stamp('user', 'answer')],
    }),
  ]);
  expect(header()).toHaveAccessibleName('Worked');
  expect(header().querySelector('[data-slot="trace-line"]')).not.toHaveAttribute('data-status');
  fireEvent.click(header());
  expect(screen.getByTestId('chat-step-group-a')).toHaveAttribute('data-state', 'closed');
  expect(screen.getByTestId('chat-step-group-a-toggle')).toHaveAccessibleName(`Done: Ran 2 commands, ${count}`);
});

const step = bash('b', 'ls');
const live = [user('Hi'), assistant([step], 'a', { running: true })];
const ended = [user('Hi'), assistant([step, text('Done')], 'a')];
const stepToggle = () => screen.getByTestId('chat-row-b-toggle');
const select = (selected: boolean) => {
  const selection = document.getSelection()!;
  if (selected) selection.selectAllChildren(row('b')!);
  else selection.removeAllRanges();
  fireEvent(document, new Event('selectionchange'));
};

it.each([
  ['a row the viewer opened', () => fireEvent.click(stepToggle()), () => fireEvent.click(stepToggle())],
  ['a selection', () => select(true), () => select(false)],
  ['focus', () => act(() => stepToggle().focus()), () => act(() => stepToggle().blur())],
])('keeps a turn that ends open while it holds %s', async (_what, hold, release) => {
  const view = show(live);
  hold();
  view.update(ended);
  await act(async () => {});
  expect(isOpen()).toBe(true);
  release();
  await waitFor(() => expect(isOpen()).toBe(false));
});

it('keeps the viewer’s own choice, whatever comes after', async () => {
  const view = show(live);
  view.update(ended);
  await waitFor(() => expect(isOpen()).toBe(false));
  fireEvent.click(header());
  view.update([...ended, prompt('More', 'u2'), assistant([text('Ok')], 'a2', { stamps: stamps('u2', ['answer']) })]);
  await act(async () => {});
  expect(isOpen()).toBe(true);
  fireEvent.click(header());
  view.update([user('Hi'), assistant([bash('b', 'ls', failed), text('Done')], 'a')]);
  await act(async () => {});
  expect(isOpen()).toBe(false);
});

it('keeps the spacing of a streaming line that becomes a step, and its text node as calls follow it', async () => {
  const turn = (role: 'answer' | 'work', ...steps: ToolCallMessagePart[]) => [
    prompt('Hi'),
    assistant([text('Let me check'), ...steps], 'a', {
      running: true,
      stamps: stamps('user', [role, ...steps.map(() => 'work' as const)]),
    }),
  ];
  const view = show(turn('answer'));
  const spacing = screen.getByTestId('chat-answer').className;
  view.update(turn('work'));
  const node = await screen.findByText('Let me check');
  view.update(turn('work', bash('b', 'ls', running)));
  expect(await screen.findByText('Let me check')).toBe(node);
  const line = screen.getByTestId('chat-step-text');
  expect(line.className).toBe(spacing);
  expect(line.closest('[data-work-turn]')).not.toHaveClass('py-0.5');
  expect(line.closest('[data-tr-message]')).not.toHaveClass('pt-3');
});

it('draws the error a turn ended on as it is, with no path menu, which each reply has once', () => {
  show([
    user('Hi'),
    assistant([bash('b', 'ls'), text('Done')]),
    assistant([text('Boom')], 'e', { custom: { errorText: 'Provider disconnected' } }),
  ]);
  expect(screen.getByTestId('chat-error-block')).toHaveTextContent('Provider disconnected');
  expect(screen.getAllByTestId('chat-message-menu-trigger')).toHaveLength(1);
});

it('links the same paths in Claude answers, Codex commentary and answers, and mock replies without sources', () => {
  const paths = '(/repo/src/a.ts:12:3), file:///repo/a%20b.ts';
  const reply = text(paths + ' and `' + paths + ' src/a.ts:12`');
  show([
    prompt('Review', 'one'),
    assistant([reply], 'a1', {
      presentation: { provider: 'claude', turnId: '["session","one"]', phase: 'final_answer', finalEligible: true },
      stamps: stamps('one', ['answer']),
    }),
    prompt('Check again', 'two'),
    assistant([reply], 'a2', {
      presentation: { provider: 'codex', turnId: '["thread","two"]', phase: 'commentary' },
      stamps: stamps('two', ['work']),
    }),
    assistant([reply], 'a3', {
      presentation: { provider: 'codex', turnId: '["thread","two"]', phase: 'final_answer', finalEligible: true },
      stamps: stamps('two', ['answer']),
    }),
    prompt('Replay', 'three'),
    assistant([reply], 'a4', { stamps: stamps('three', ['answer']) }),
  ]);
  fireEvent.click(header());
  const answers = screen.getAllByTestId('chat-answer');
  expect(answers).toHaveLength(3);
  for (const part of [...answers, screen.getByTestId('chat-step-text')]) {
    expect(
      within(part)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual([
      '/repo/src/a.ts:12:3',
      'file:///repo/a%20b.ts',
      '/repo/src/a.ts:12:3',
      'file:///repo/a%20b.ts',
      'src/a.ts:12',
    ]);
  }
});
