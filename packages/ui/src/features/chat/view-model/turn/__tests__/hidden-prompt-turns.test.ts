import { expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { buildTurns } from '../build-turns';
import { TurnCache } from '../turn-cache';
import type { TurnModel, TurnScope, TurnUnit } from '../types';
import { assistant, bash, call, presented, scope, sources, system, text, user } from './fixtures';

function timed(message: ThreadMessage, totalStreamTime: number) {
  if (message.role !== 'assistant') throw new Error('Expected an assistant fixture');
  return {
    ...message,
    metadata: {
      ...message.metadata,
      timing: { streamStartTime: 0, totalStreamTime, totalChunks: 0, toolCallCount: 0 },
    },
  };
}

const NOW = 1_700_000_100_000;
const build = (messages: ThreadMessage[], options: Partial<TurnScope> = {}, cache?: TurnCache) =>
  buildTurns(messages, scope(options), cache, NOW);
const label = ({ part }: TurnUnit) =>
  part.type === 'tool-call' ? part.toolName : part.type === 'text' ? part.text : part.type;
const roles = (model: TurnModel, id: string) => {
  const slice = model.slices.get(id)!;
  return { work: slice.work.map(label), markers: slice.markers.map(label), answer: slice.answer.map(label) };
};

it('preserves both answers and the event when a page supplies the earlier prompt group', () => {
  const first = timed(assistant('a1', [bash('check'), text('Full earlier answer')], { turnGroup: 'p1' }), 3200);
  const later = timed(
    assistant('a2', [text('Task reply')], {
      turnGroup: 'p2',
      hiddenPromptEvent: 'Tests finished',
    }),
    700,
  );
  const cache = new TurnCache();
  const current = build([later], {}, cache);
  expect(current.slices.get('a2')?.hiddenPromptEvent).toBe('Tests finished');
  const paged = build([user('u1'), first, later], {}, cache);
  expect(roles(paged, 'a1')).toEqual({ work: ['Bash'], markers: [], answer: ['Full earlier answer'] });
  expect(roles(paged, 'a2')).toEqual({ work: [], markers: [], answer: ['Task reply'] });
  expect(paged.slices.get('a1')?.footer).toBe(false);
  expect(paged.slices.get('a2')).toMatchObject({ header: false, footer: true, hiddenPromptEvent: 'Tests finished' });
  expect([...paged.turns.values()].map((turn) => turn.durationMs)).toEqual([3900]);
});

it('keeps the earlier answer when a live Claude epoch arrives and then carries its notification', () => {
  const first = assistant('a1', [text('Earlier answer')], {
    partSources: sources(1, presented({ provider: 'claude', turnId: 't1' })),
  });
  const pending = assistant('a2', [text('Follow-up')], {
    partSources: sources(1, presented({ provider: 'claude', turnId: 't2', state: 'running' })),
  });
  const cache = new TurnCache();
  const active = build([user('u1'), first, pending], { isRunning: true, runAfter: 'a1' }, cache);
  expect(active.turns.size).toBe(1);
  expect(roles(active, 'a1').answer).toEqual(['Earlier answer']);
  const final = assistant('a2', [text('Follow-up')], {
    partSources: sources(1, presented({ provider: 'claude', turnId: 't2' })),
    hiddenPromptEvent: 'Background task finished',
  });
  const complete = build([user('u1'), first, final], {}, cache);
  expect(complete.slices.get('a2')?.hiddenPromptEvent).toBe('Background task finished');
  expect(roles(complete, 'a2').answer).toEqual(['Follow-up']);
});

it('keeps ordinary visible and unknown turns in their original structure', () => {
  const model = build([
    user('u1'),
    assistant('a1', [bash('check'), text('First')]),
    assistant('a2', [text('Second')]),
    user('u2'),
    assistant('a3', [text('Third')]),
  ]);
  expect([...model.turns.values()].map(({ lastMessageId, hasWork }) => [lastMessageId, hasWork])).toEqual([
    ['a2', true],
    ['a3', false],
  ]);
  expect([...model.slices.values()].map(({ messageId, header, footer }) => [messageId, header, footer])).toEqual([
    ['a1', true, false],
    ['a2', false, true],
    ['a3', false, true],
  ]);
});

it('keeps steer and compaction inside the turn until a queued prompt is delivered', () => {
  const first = [
    user('prompt'),
    assistant('work', [bash('pwd'), text('First pass')], { turnGroup: 'first' }),
    user('steer', 'Use the other directory', { steered: true }),
    system('compact', { compaction: {} }),
    assistant('answer', [text('Done')], { turnGroup: 'first' }),
  ];
  const waiting = build([...first, user('next', 'Continue', { queued: true })]);
  expect(waiting.turns.size).toBe(1);
  expect(roles(waiting, 'work').answer).toEqual(['First pass']);
  expect(waiting.slices.get('answer')?.answer).toHaveLength(1);
  const delivered = build([...first, user('next'), assistant('reply', [text('Continued')], { turnGroup: 'second' })]);
  expect(delivered.turns.size).toBe(2);
});

it.each(['claude', 'codex'] as const)('keeps the same answers in live and replayed %s transcripts', (provider) => {
  const messages = (history: boolean) => [
    user('prompt'),
    ...[
      [bash('check'), text('Files checked')],
      [text('Choose a target'), call('AskUserQuestion', {}), bash('run'), text('Checks passed')],
    ].map((parts, index) =>
      assistant(
        `part-${index}`,
        parts,
        history && provider === 'claude'
          ? { turnGroup: `prompt-${index}` }
          : { partSources: sources(parts.length, presented({ provider, turnId: `turn-${index}` })) },
      ),
    ),
  ];
  const replayed = build(messages(true));
  const live = build(messages(false), { isRunning: true });
  for (const model of [live, replayed]) {
    expect(model.turns.size).toBe(1);
    expect(roles(model, 'part-0')).toEqual({ work: ['Bash'], markers: [], answer: ['Files checked'] });
    expect(roles(model, 'part-1')).toEqual({
      work: ['Bash'],
      markers: ['AskUserQuestion'],
      answer: ['Choose a target', 'Checks passed'],
    });
  }
});

it.each(['turnGroup', 'providerTurn'] as const)('preserves a changed %s across compaction', (identity) => {
  const meta = (id: string) =>
    identity === 'turnGroup' ? { turnGroup: id } : { partSources: sources(1, presented({ turnId: id })) };
  const model = build([
    user('prompt'),
    assistant('before', [text('Before')], meta('first')),
    system('compact', { isCompacted: true }),
    assistant('after', [text('After')], meta('second')),
  ]);
  expect([...model.turns.values()].map(({ lastMessageId }) => lastMessageId)).toEqual(['before', 'after']);
});

it('shows a task notification and its answer boundary once per prompt', () => {
  const meta = { turnGroup: 'task', hiddenPromptEvent: 'Task finished' };
  const model = build([
    user('prompt'),
    assistant('first', [text('First answer')], { turnGroup: 'first' }),
    assistant('note', [text('Checking the result')], meta),
    system('compact', { isCompacted: true }),
    assistant('reply', [bash('verify'), text('Verified')], meta),
    assistant('next-task', [text('Another result')], { ...meta, turnGroup: 'another-task' }),
  ]);
  expect([...model.slices.values()].filter((slice) => slice.hiddenPromptEvent).map((slice) => slice.messageId)).toEqual(
    ['note', 'next-task'],
  );
  expect(roles(model, 'first').answer).toEqual(['First answer']);
  expect(roles(model, 'note').work).toEqual(['Checking the result']);
  expect(roles(model, 'reply').answer).toEqual(['Verified']);

  const before = assistant('before-compaction', [text('The task returned')], meta);
  const after = assistant('after-compaction', [text('Verified')], meta);
  const cache = new TurnCache();
  expect(build([after], {}, cache).slices.get(after.id)?.hiddenPromptEvent).toBe('Task finished');
  const paged = build(
    [
      before,
      assistant('intervening', [text('Another reply')], { turnGroup: 'another' }),
      system('compact', { isCompacted: true }),
      after,
    ],
    {},
    cache,
  );
  expect(paged.turns.size).toBe(2);
  expect(paged.slices.get(before.id)?.hiddenPromptEvent).toBe('Task finished');
  expect(paged.slices.get(after.id)?.hiddenPromptEvent).toBeUndefined();
});

it('keeps the divider and answers aligned in live and reloaded replies across compaction', () => {
  function transcript(history: boolean) {
    const notification = { hiddenPromptEvent: 'Task finished' };
    const identity = (id: string, count: number) => ({
      turnGroup: id,
      ...(history ? {} : { partSources: sources(count, presented({ provider: 'claude', turnId: id })) }),
    });
    return [
      user('prompt'),
      assistant('first', [text('First answer')], identity('first', 1)),
      assistant('note', [text('Checking the result')], { ...identity('task', 1), ...notification }),
      system('compact', { isCompacted: true }),
      assistant('reply', [bash('verify'), text('Verified')], {
        ...identity('task', 2),
        ...notification,
      }),
    ];
  }
  for (const history of [false, true]) {
    const model = build(transcript(history));
    expect(model.turns.size).toBe(1);
    expect(
      [...model.slices.values()].filter((slice) => slice.hiddenPromptEvent).map((slice) => slice.messageId),
    ).toEqual(['note']);
    expect(roles(model, 'first').answer).toEqual(['First answer']);
    expect(roles(model, 'note').work).toEqual(['Checking the result']);
    expect(roles(model, 'reply').answer).toEqual(['Verified']);
  }
});
