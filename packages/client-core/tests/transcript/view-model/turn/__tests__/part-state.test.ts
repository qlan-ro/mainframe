import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../../../../src/transcript/view-model/transcript-message';
import type { TranscriptPresentation } from '@qlan-ro/mainframe-types';
import { buildTurns, partState } from '../../../../../src/transcript/view-model/turn/build-turns';
import { TurnCache } from '../../../../../src/transcript/view-model/turn/turn-cache';
import type { PartState, TurnScope } from '../../../../../src/transcript/view-model/turn/types';
import { assistant, bash, call as callOf, presented, prompt, scope, sources, system, text, user } from './fixtures';

/** Every combination. A column is what the part's own messages say of its end: nothing, finished, stopped, error. */
const TABLE: readonly (readonly [string, readonly PartState[]])[] = [
  ['', ['neutral', 'finished', 'stopped', 'error']],
  ['live', ['going', 'going', 'going', 'going']],
  ['child', ['going', 'going', 'going', 'going']],
  ['live child', ['going', 'going', 'going', 'going']],
  ['waits', ['needs-you', 'needs-you', 'needs-you', 'needs-you']],
  ['waits live', ['needs-you', 'needs-you', 'needs-you', 'needs-you']],
  ['waits child', ['needs-you', 'needs-you', 'needs-you', 'needs-you']],
  ['waits live child', ['needs-you', 'needs-you', 'needs-you', 'needs-you']],
];
const ENDS = [undefined, 'finished', 'stopped', 'error'] as const;

it.each(TABLE)('the rule: %s', (rest, expected) => {
  const is = (word: string) => rest.split(' ').includes(word);
  const states = ENDS.map((ended) =>
    partState({ needsYou: is('waits'), live: is('live'), ...(ended && { ended }) }, is('child')),
  );
  expect(states).toEqual(expected);
});

type Said = TranscriptPresentation['state'];
const open = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
const states = (messages: TranscriptMessage[], options: Partial<TurnScope> = {}) =>
  [...buildTurns(messages, scope(options)).turns.values()].map((turn) => partState(turn, false));
const said = (state: Said, turnId = 'turn') => ({ partSources: sources(1, presented({ state, turnId })) });
const one = [user('u1'), assistant('a1', [bash('ls')])];
const steered = [...one, user('u2'), assistant('a2', [bash('pwd')])];
const runs = { isRunning: true };
const boom = assistant('e1', [text('Boom')], { errorText: 'Boom' });
/** The first prompt, with the end the daemon read of its turn. */
const ended = (end?: 'finished' | 'stopped' | 'error') => (end ? prompt('u1', 'u1', { facts: { end } }) : user('u1'));
const END = { completed: 'finished', cancelled: 'stopped', failed: 'error' } as const;

describe('a part is going while the session runs', () => {
  it('when it is the last one, whatever its provider says of it', () => {
    for (const state of ['running', 'completed', 'cancelled', 'failed', 'invalid'] as const)
      expect(states([user('u1'), assistant('a1', [bash('ls')], said(state))], runs)).toEqual(['going']);
    expect(states([...one, boom], runs)).toEqual(['going']);
    expect(states(steered, runs)).toEqual(['neutral', 'going']);
  });

  it('when it lies after the start of the run, where that was seen', () => {
    expect(states(steered, { ...runs, runAfter: null })).toEqual(['going', 'going']);
    expect(states(steered, { ...runs, runAfter: 'u1' })).toEqual(['going', 'going']);
    expect(states(steered, { ...runs, runAfter: 'a1' })).toEqual(['neutral', 'going']);
    expect(states(steered, { ...runs, runAfter: 'not-loaded' })).toEqual(['neutral', 'going']);
  });

  const asked = { ...open, approval: { id: 'x' } } as never;
  const monitor = (over: object) => ({ ...bash('x', over), toolName: 'Monitor' }) as never;
  it.each([
    // An approval nobody asks for now, before and after the provider placed it.
    ['awaits an approval', bash('ls', asked), undefined, 'neutral'],
    ['awaits an approval', bash('ls', asked), 'running', 'going'],
    ['awaits an approval', bash('ls', asked), 'completed', 'finished'],
    // A monitor is no step: it holds nothing open, whatever its turn says.
    ['is a monitor', monitor(open), undefined, 'neutral'],
    ['is a monitor', monitor(open), 'running', 'neutral'],
    ['is a monitor', monitor(open), 'completed', 'finished'],
    ['came back', bash('ls'), undefined, 'neutral'],
    ['came back', bash('ls'), 'running', 'neutral'],
    ['came back', bash('ls'), 'completed', 'finished'],
  ] as const)('and an earlier one by a step that %s: %j placed as %s', (_name, step, state, expected) => {
    const first = assistant('a1', [step, text('Hm')], state && { partSources: sources(2, presented({ state })) });
    const lead = ended(state === 'completed' ? 'finished' : undefined);
    expect(states([lead, first, user('u2'), assistant('a2', [text('Hi')])], runs)).toEqual([expected, 'going']);
  });

  it('does not attribute an earlier open step to a later run', () => {
    const cut = (over?: { partSources: object }, state?: keyof typeof END) => [
      ended(state && END[state]),
      assistant('a1', [bash('ls', open)], over),
      user('u2'),
      assistant('a2', [text('Hi')]),
    ];
    expect(states(cut(), runs)).toEqual(['neutral', 'going']);
    expect(states(cut(), { ...runs, runAfter: 'u2' })).toEqual(['neutral', 'going']);
    expect(states(cut(said('running')), { ...runs, runAfter: 'u2' })).toEqual(['going', 'going']);
    expect(states(cut(said('invalid')), runs)).toEqual(['neutral', 'going']);
    expect(states(cut(said('completed'), 'completed'), runs)).toEqual(['finished', 'going']);
    expect(states(cut(said('cancelled'), 'cancelled'), runs)).toEqual(['stopped', 'going']);
    expect(states(cut(said('failed'), 'failed'), runs)).toEqual(['error', 'going']);
  });

  it.each([
    ['a queued prompt', user('q', 'x', { queued: true })],
    ['a send that failed', user('f', 'x', { pending: true, error: 'offline' })],
    ['a compaction', system('s', { isCompacted: true })],
  ])('and stays the last one above %s', (_name, message) => {
    expect(states([...one, message], runs)).toEqual(['going']);
  });

  it('and not when the run began after it, with a prompt on its way: an ended turn does not wake', () => {
    const done = [
      ended('finished'),
      assistant('a1', [bash('ls')], said('completed')),
      user('p', 'x', { pending: true }),
    ];
    expect(states(done, { ...runs, runAfter: 'a1' })).toEqual(['finished']);
    // The run in progress is this one's: what is sent into it ends nothing.
    expect(states(done, { ...runs, runAfter: 'u1' })).toEqual(['going']);
    expect(states(done, runs)).toEqual(['going']);
    // With nothing on its way the agent went on by itself.
    const failed = user('f', 'x', { pending: true, error: 'offline' });
    for (const after of [[], [failed]])
      expect(states([...done.slice(0, 2), ...after], { ...runs, runAfter: 'a1' })).toEqual(['going']);
  });

  it('and only then: nothing in an idle session is going by itself', () => {
    expect(states(steered, { runAfter: null })).toEqual(['neutral', 'neutral']);
    expect(states([user('u1'), assistant('a1', [bash('ls', open)])], {})).toEqual(['neutral']);
  });
});

describe('how a part ended is what the daemon read of its turn', () => {
  it.each(['finished', 'stopped', 'error'] as const)('a turn whose facts end %s is %s', (end) => {
    expect(states([ended(end), assistant('a1', [bash('ls')])])).toEqual([end]);
  });

  it('is nothing when the daemon read no end', () => {
    expect(states(one)).toEqual(['neutral']);
    expect(states([user('u1'), assistant('a1', [bash('ls')], said('completed'))])).toEqual(['neutral']);
  });
});

it('is the only part that waits when an earlier one’s background agent asks nothing', () => {
  const nested = [assistant('n', [bash('rm', { toolCallId: 'ask', ...open })])];
  const agent = { ...bash('x'), toolName: 'Task', toolCallId: 'agent', messages: nested } as never;
  const asked = (messages: TranscriptMessage[]) => states(messages, { pendingToolIds: new Set(['ask']) });
  expect(asked([user('u1'), assistant('a1', [agent])])).toEqual(['needs-you']);
  expect(asked([user('u1'), assistant('a1', [agent]), user('u2'), assistant('a2', [text('B')])])).toEqual([
    'neutral',
    'neutral',
  ]);
});

describe('a step that awaits approval and the end of its part', () => {
  const asked = (over: object = {}) => bash('ls', { ...open, approval: { id: 'x' }, ...over } as never);
  const part = (step: ReturnType<typeof bash>, over?: object, end?: 'finished') => [
    ended(end),
    assistant('a1', [step], over),
  ];
  const pending = { pendingToolIds: new Set(['ask']) };

  it('cuts an earlier provider turn short in a part a later one completed', () => {
    const two = [asked(), text('Done')];
    const of = [presented({ state: 'running', turnId: 't1' }), presented({ state: 'completed', turnId: 't2' })];
    const partSources = { 0: sources(1, of[0]!)[0], 1: sources(1, of[1]!)[0] };
    expect(states([user('u1'), assistant('a1', two, { partSources })])).toEqual(['neutral']);
  });

  it('waits on the viewer when the request is there, also once its turn completed', () => {
    const step = asked({ toolCallId: 'ask', result: 'ok' });
    for (const state of ['running', 'completed'] as const)
      expect(states(part(step, said(state), state === 'completed' ? 'finished' : undefined), pending)).toEqual([
        'needs-you',
      ]);
    // Answered, the same part says what its provider says.
    const answered = asked({ toolCallId: 'ask', result: 'ok', approval: undefined });
    expect(states(part(answered, said('completed'), 'finished'))).toEqual(['finished']);
  });
});

describe('whether a neutral part may fold by itself', () => {
  it.each([
    ['settled', { result: 'ok' }, false],
    ['lost', { result: undefined }, true],
    ['open', open, true],
    ['asked for, with the request gone', { ...open, approval: { id: 'x' } } as never, true],
  ] as const)('a step that is %s', (_name, over, unclear) => {
    const [turn] = buildTurns([user('u1'), assistant('a1', [bash('ls', over)])], scope()).turns.values();
    expect(turn!.unclear).toBe(unclear);
  });

  it('not over an open step its cancelled turn stopped', () => {
    const [turn] = buildTurns(
      [user('u1'), assistant('a1', [bash('ls', open)], said('cancelled'))],
      scope(),
    ).turns.values();
    expect(turn!.unclear).toBe(false);
  });

  it('a sub-agent’s call is judged with what the daemon lists of it', () => {
    const [turn] = buildTurns([user('u1'), assistant('a1', [callOf('Task', {}, open)])], scope()).turns.values();
    expect(turn!.unclear).toBe(false);
    expect(turn!.children[0]!.status).toBe('unknown');
  });
});

describe('a turn’s object is another one when only its evidence moved', () => {
  const call = (over: object) => [user('u1'), assistant('a1', [bash('ls', { toolCallId: 'b', ...over })])];
  const at = (state: Said) => [
    ended(state === 'completed' ? 'finished' : undefined),
    assistant('a1', [bash('ls', { toolCallId: 'b' })], said(state)),
  ];
  type Build = readonly [TranscriptMessage[], Partial<TurnScope>];
  it.each<[string, Build, Build]>([
    ['how it ended', [at('running'), {}], [at('completed'), {}]],
    ['whether it is of the run', [steered, { ...runs, runAfter: 'u1' }], [steered, { ...runs, runAfter: 'a1' }]],
    ['whether the session runs', [steered, { runAfter: null }], [steered, { ...runs, runAfter: null }]],
    ['whether an outcome is unknown', [call({ result: undefined }), {}], [call({ result: 'ok' }), {}]],
  ])('%s', (_what, [before, options], [after, then]) => {
    const cache = new TurnCache();
    const first = (messages: TranscriptMessage[], given: Partial<TurnScope>) =>
      [...buildTurns(messages, scope(given), cache).turns.values()][0]!;
    const turn = first(before, options);
    expect(first(before, { ...options })).toBe(turn);
    const next = first(after, then);
    const read = ({ needsYou, live, ended, unclear }: typeof turn) => [needsYou, live, ended, unclear];
    expect(read(next)).not.toEqual(read(turn));
  });
});
