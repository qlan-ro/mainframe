/**
 * Steps inside blocks, from records shaped like the daemon's (`engine/walk.rs`, `engine/blocks*.rs`):
 * a block has no record, an inner step is `<id>#<index>` from 0 per enclosing block, and the list
 * comes sorted by stepRef.
 */
import { beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AutomationRunSummary, AutomationStep, AutomationTimelineEntry } from '../../contract';
import { useAutomationsStore } from '../../data/use-automations-store';
import { loop, notify, openAll, outline, record, repeat, retry, show, when, type Status } from './run-tree-harness';

vi.mock('@/lib/session-nav', () => ({ openSessionById: vi.fn() }));

beforeEach(() => useAutomationsStore.setState({ libraries: {}, interactions: [], catalog: [] }));

it.each<[string, AutomationStep[], AutomationTimelineEntry[], Partial<AutomationRunSummary>, string[]]>([
  [
    'a repeat, with the failure of its second pass',
    [notify('z-first'), repeat('each', notify('read'), notify('post'))],
    [record('z-first'), record('read#0'), record('post#0'), record('read#1', 'failed')],
    { status: 'failed', error: 'read#1 broke' },
    [
      'z-first succeeded',
      'each failed',
      '  [Pass 1]',
      '    read#0 succeeded',
      '    post#0 succeeded',
      '  [Pass 2]',
      '    read#1 failed',
      '    post#1 unstarted',
    ],
  ],
  [
    'passes in number order, not text order',
    [repeat('each', notify('a'))],
    Array.from({ length: 11 }, (_, i) => record(`a#${i}`)),
    {},
    ['each succeeded', ...Array.from({ length: 11 }, (_, i) => [`  [Pass ${i + 1}]`, `    a#${i} succeeded`]).flat()],
  ],
  [
    'a retry that worked on its second attempt',
    [retry('again', 3, notify('a'))],
    [record('a#0', 'failed'), record('a#1')],
    {},
    ['again succeeded', '  [Attempt 1]', '    a#0 failed', '  [Attempt 2]', '    a#1 succeeded'],
  ],
  [
    'a retry between two attempts',
    [retry('again', 3, notify('a'))],
    [record('a#0', 'failed')],
    { status: 'running' },
    ['again running', '  [Attempt 1]', '    a#0 failed'],
  ],
  [
    'parallel branches, one of them kept going after a failure',
    [{ id: 'split', kind: 'parallel', branches: [[notify('a', true)], [notify('b')]] }],
    [record('a#0', 'failed'), record('b#1', 'waiting')],
    { status: 'waiting' },
    ['split waiting', '  [Branch 1]', '    a#0 failed', '  [Branch 2]', '    b#1 waiting'],
  ],
  [
    'a repeat inside a repeat, and an if that adds no number of its own',
    [repeat('outer', when('check', [notify('yes')], [notify('no')]), repeat('inner', notify('cell')))],
    [record('yes#0'), record('cell#0#0'), record('cell#0#1'), record('no#1'), record('cell#1#0')],
    {},
    [
      'outer succeeded',
      '  [Pass 1]',
      '    check#0 succeeded',
      '      [Then]',
      '        yes#0 succeeded',
      '    inner#0 succeeded',
      '      [Pass 1]',
      '        cell#0#0 succeeded',
      '      [Pass 2]',
      '        cell#0#1 succeeded',
      '  [Pass 2]',
      '    check#1 succeeded',
      '      [Otherwise]',
      '        no#1 succeeded',
      '    inner#1 succeeded',
      '      [Pass 1]',
      '        cell#1#0 succeeded',
    ],
  ],
  [
    'a record whose step was deleted or moved since the run',
    [notify('a')],
    [record('a'), record('gone#0', 'failed')],
    { status: 'failed', error: 'gone#0 broke' },
    ['a succeeded', 'gone#0 failed'],
  ],
])('draws %s', async (_name, steps, records, run, drawn) => {
  await show(steps, records, run);
  await openAll();
  expect(outline()).toEqual(drawn);
});

it.each<[string, AutomationStep[], AutomationTimelineEntry[], AutomationRunSummary['status'], string[]]>([
  [
    'after the step that waits, in its pass and in the recipe',
    [notify('list'), repeat('each', notify('read'), when('check', [notify('fix')]), notify('post')), notify('end')],
    [record('list'), record('read#0'), record('fix#0'), record('post#0'), record('read#1', 'waiting')],
    'waiting',
    [
      'list succeeded',
      'each waiting',
      '  [Pass 1]',
      '    read#0 succeeded',
      '    check#0 succeeded',
      '      [Then]',
      '        fix#0 succeeded',
      '    post#0 succeeded',
      '  [Pass 2]',
      '    read#1 waiting',
      '    check#1 upcoming',
      '    post#1 upcoming',
      'end upcoming',
    ],
  ],
  [
    'after a branch that failed, while the other goes on',
    [
      {
        id: 'split',
        kind: 'parallel',
        branches: [
          [notify('a'), notify('a2')],
          [notify('b'), notify('b2')],
        ],
      },
    ],
    [record('a#0', 'failed'), record('b#1', 'running')],
    'running',
    [
      'split running',
      '  [Branch 1]',
      '    a#0 failed',
      '    a2#0 unstarted',
      '  [Branch 2]',
      '    b#1 running',
      '    b2#1 upcoming',
    ],
  ],
  [
    'but not where an if was passed over or an earlier attempt gave up',
    [when('check', [notify('yes')]), retry('again', 3, notify('a'), notify('b'))],
    [record('a#0', 'failed'), record('a#1', 'running')],
    'running',
    ['again running', '  [Attempt 1]', '    a#0 failed', '  [Attempt 2]', '    a#1 running', '    b#1 upcoming'],
  ],
])('draws the steps that have not run %s', async (_name, steps, records, status, drawn) => {
  await show(steps, records, { status });
  await openAll();
  expect(outline()).toEqual(drawn);
});

it('says in words which steps never started, and what each would have done', async () => {
  const ask: AutomationStep = { id: 'tidy', kind: 'ask_agent', prompt: ['Remove the worktree'] };
  await show([notify('a'), ask], [record('a', 'failed')], { status: 'failed', error: 'a broke' });
  const row = screen.getByTestId('automations-run-upcoming-tidy');
  expect(row).toHaveTextContent('Ask agentRemove the worktreeNot started');
});

it('folds finished passes into one timed row, and keeps the failed and the current one open', async () => {
  const passes: [number, Status?][] = [[0], [10_000, 'failed'], [20_000], [102_000], [113_000, 'waiting']];
  const records = passes.map(([startedAt, status], i) => ({
    ...record(`a#${i}`, status),
    startedAt,
    finishedAt: status === 'waiting' ? undefined : startedAt + 10_000,
  }));
  await show([repeat('each', notify('a', true))], records, { status: 'waiting' });
  expect(outline()).toEqual([
    'each waiting',
    '  each-done succeeded',
    '  [Pass 2]',
    '    a#1 failed',
    '  [Pass 5]',
    '    a#4 waiting',
  ]);
  const done = screen.getByRole('button', { name: /3 passes done/ });
  expect(done).toHaveTextContent('1m 52s');
  await userEvent.click(done);
  expect(outline()).toContain('    [Pass 1]');
});

it('says how many passes a repeat will have', async () => {
  const list = { ...record('list'), outputPreview: JSON.stringify({ prs: ['one', 'two', 'three'] }) };
  await show([notify('list'), repeat('each', notify('a'))], [list, record('a#0', 'waiting')], { status: 'waiting' });
  expect(screen.getByText('Repeat for each · Pass 1 of 3')).toBeInTheDocument();
});

it.each<[string, AutomationStep, string[], AutomationRunSummary['status'], string]>([
  ['a finished repeat', repeat('b', notify('a')), ['a#0', 'a#1'], 'succeeded', 'Repeat for each · 2 passes'],
  ['one pass', repeat('b', notify('a')), ['a#0'], 'succeeded', 'Repeat for each · 1 pass'],
  ['a loop on its second pass', loop('b', 9, notify('a')), ['a#0', 'a#1'], 'waiting', 'Repeat until · Pass 2'],
  ['a retry', retry('b', 3, notify('a')), ['a#0'], 'succeeded', 'Retry on failure · 1 attempt'],
])('names %s', async (_name, step, refs, status, label) => {
  const last = status === 'waiting' ? 'waiting' : 'succeeded';
  await show(
    [step],
    refs.map((ref, i) => record(ref, i === refs.length - 1 ? last : 'succeeded')),
    { status },
  );
  expect(screen.getByText(label)).toBeInTheDocument();
});

it('opens the failed step inside a block by itself', async () => {
  await show([repeat('each', notify('a'))], [record('a#0', 'failed')], { status: 'failed', error: 'a#0 broke' });
  expect(screen.getByTestId('automations-run-step-a#0-error')).toHaveTextContent('a#0 broke');
  expect(screen.queryByTestId('automations-run-error')).not.toBeInTheDocument();
});

// No step failed in these, so only the run itself holds the reason.
it.each([
  ['a loop that used up its passes', [loop('poll', 2, notify('a'))], ['a#0', 'a#1'], ['Failed', 'Succeeded']],
  ['a repeat that never got a list', [notify('a'), repeat('each', notify('b'))], ['a'], ['Succeeded', 'Not started']],
])('says why %s failed', async (_name, steps, refs, marks) => {
  const error = 'stopped without its condition being met';
  await show(
    steps,
    refs.map((ref) => record(ref)),
    { status: 'failed', error },
  );
  expect(screen.getByTestId('automations-run-error')).toHaveTextContent(error);
  expect(screen.getAllByRole('img').map((mark) => mark.getAttribute('aria-label'))).toEqual(marks);
});

it('lets the person answer an Ask me form waiting inside a block', async () => {
  const ask: AutomationStep = { id: 'ask', kind: 'ask_me', title: 'Merge it?', fields: [] };
  const respondInteraction = vi.fn(async () => {});
  useAutomationsStore.setState({
    interactions: [
      {
        id: 'ix-2',
        runId: 'run-1',
        stepRef: 'ask#1',
        title: 'Merge it?',
        fields: [{ key: 'ok', type: 'choice', label: 'OK', options: ['yes', 'no'], required: true }],
        status: 'pending',
        createdAt: 1,
        resolvedAt: null,
      },
    ],
  });
  await show(
    [repeat('each', ask)],
    [
      { ...record('ask#0'), kind: 'ask_me', interactionId: 'ix-1' },
      { ...record('ask#1', 'waiting'), kind: 'ask_me', interactionId: 'ix-2' },
    ],
    { status: 'waiting', finishedAt: null },
    { respondInteraction },
  );
  expect(screen.queryByTestId('automations-run-step-ask#0-form')).not.toBeInTheDocument();
  await userEvent.click(screen.getByTestId('automations-run-step-ask#1-form-field-ok-option-yes'));
  await userEvent.click(screen.getByTestId('automations-run-step-ask#1-form-submit'));
  await waitFor(() => expect(respondInteraction).toHaveBeenCalledExactlyOnceWith('ix-2', { ok: 'yes' }));
});
