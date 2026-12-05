import { expect, it } from 'vitest';
import { groupSteps, groupTurnSteps, type Grouping } from '../../../../../src/transcript/view-model/turn/group-steps';
import type { MessageSlice, ToolPart, TurnUnit } from '../../../../../src/transcript/view-model/turn/types';
import { bash, call, text } from './fixtures';

const unit = (part: ToolPart): TurnUnit => ({ key: part.toolCallId, messageId: 'm', index: 0, part });
const read = (id: string, overrides = {}) => unit(call('Read', { file_path: id }, { toolCallId: id, ...overrides }));
const run = (id: string) => unit(bash('pnpm test', { toolCallId: id }));
const named = (toolName: string, id: string) => unit(call(toolName, {}, { toolCallId: id }));
const words: TurnUnit = { key: 'words', messageId: 'm', index: 0, part: text('Next') as TurnUnit['part'] };
const shape = (units: TurnUnit[], grouping: Partial<Grouping> = {}) =>
  groupSteps(units, { pending: new Set(), ...grouping }).map((step) =>
    step.type === 'group' ? step.units.map((u) => u.key) : step.key,
  );

it('folds calls in a row into one step, whatever they are, keyed by the first', () => {
  const steps = groupSteps([read('a'), run('b'), named('Edit', 'c')], { pending: new Set() });
  expect(steps).toHaveLength(1);
  expect(steps[0]).toMatchObject({ type: 'group', key: 'a' });
  expect(shape([read('a'), run('b'), named('Edit', 'c')])).toEqual([['a', 'b', 'c']]);
});

it('leaves a call by itself as a row', () => {
  expect(shape([read('a')])).toEqual(['a']);
  expect(shape([read('a'), words, run('b')])).toEqual(['a', 'words', 'b']);
});

it('ends a run at text and at a call that waits on a request, and takes a failed call into it', () => {
  expect(shape([read('a'), read('b'), words, run('c'), run('d')])).toEqual([['a', 'b'], 'words', ['c', 'd']]);
  expect(shape([read('a'), read('bad', { isError: true }), read('c')])).toEqual([['a', 'bad', 'c']]);
  expect(shape([read('a'), read('b'), read('c')], { pending: new Set(['b']) })).toEqual(['a', 'b', 'c']);
});

it('keeps the calls with a row of their own kind out of a run', () => {
  expect(
    shape([
      read('a'),
      named('Task', 'agent'),
      read('b'),
      named('Artifact', 'page'),
      read('c'),
      named('Skill', 'skill'),
      read('d'),
    ]),
  ).toEqual(['a', 'agent', 'b', 'page', 'c', 'skill', 'd']);
});

it('keeps a command that returned while its work goes on as a row', () => {
  const detached = (id: string) =>
    unit(bash('pnpm dev', { toolCallId: id, args: { command: 'pnpm dev', run_in_background: true } }));
  expect(shape([run('a'), detached('b'), run('c')], { background: new Set(['b']) })).toEqual(['a', 'b', 'c']);
  // Its work is over: it is a step like the others.
  expect(shape([run('a'), detached('b'), run('c')])).toEqual([['a', 'b', 'c']]);
});

it('takes a command in progress into its run though the list of running work names it', () => {
  const waiting = unit(bash('sleep 60', { toolCallId: 'wait', result: undefined, status: { type: 'running' } }));
  expect(shape([run('a'), waiting], { open: true, background: new Set(['wait']) })).toEqual([['a', 'wait']]);
  // Listed a moment longer than it ran: still a step like the others.
  expect(shape([run('a'), run('b')], { open: true, background: new Set(['b']) })).toEqual([['a', 'b']]);
});

it('folds the last run of work that still goes, with the call in progress in it', () => {
  const going = read('going', { result: undefined, status: { type: 'running' } });
  expect(shape([read('a'), read('b')], { open: true })).toEqual([['a', 'b']]);
  expect(shape([read('a'), going], { open: true })).toEqual([['a', 'going']]);
  expect(shape([going], { open: true })).toEqual(['going']);
  // Work that is over: a call with no outcome says nothing went well, and stays a row.
  expect(shape([read('a'), read('b'), going])).toEqual([['a', 'b'], 'going']);
});

it('marks the last run of work that still goes as the one the next call joins', () => {
  const live = (units: TurnUnit[], open: boolean) =>
    groupSteps(units, { pending: new Set(), open }).flatMap((step) => (step.type === 'group' ? [step.live] : []));
  expect(live([read('a'), read('b'), words, read('c'), read('d')], true)).toEqual([false, true]);
  expect(live([read('a'), read('b'), words], true)).toEqual([false]);
  expect(live([read('a'), read('b')], false)).toEqual([false]);
});

it('keeps every step a row when asked', () => {
  expect(shape([read('a'), read('b'), words], { keepExpanded: true })).toEqual(['a', 'b', 'words']);
});

/** A message's slice: its calls as work, in order, `follows` the one before unless said otherwise. */
const slice = (messageId: string, units: TurnUnit[], follows = true): MessageSlice => ({
  messageId,
  turnKey: 'turn',
  work: units.filter((item) => item !== words).map((item, index) => ({ ...item, messageId, index })),
  markers: [],
  answer: units.filter((item) => item === words).map((item) => ({ ...item, messageId, index: units.length })),
  header: false,
  footer: false,
  follows,
});
const drawn = (slices: MessageSlice[], grouping: Partial<Grouping> = {}) =>
  [...groupTurnSteps(slices, { pending: new Set(), ...grouping })].map(([messageId, steps]) => [
    messageId,
    steps.map((step) => (step.type === 'group' ? step.units.map((item) => item.key) : step.key)),
  ]);

it('carries a run of calls from one message into the next, and draws it where it began', () => {
  expect(drawn([slice('m1', [read('a')], false), slice('m2', [run('b')]), slice('m3', [run('c'), words])])).toEqual([
    ['m1', [['a', 'b', 'c']]],
    ['m2', []],
    ['m3', ['words']],
  ]);
});

it('ends a run where something is drawn between two messages', () => {
  expect(drawn([slice('m1', [read('a'), read('b')], false), slice('m2', [run('c'), run('d')], false)])).toEqual([
    ['m1', [['a', 'b']]],
    ['m2', [['c', 'd']]],
  ]);
  // The text that ends a message ends its run too.
  expect(drawn([slice('m1', [read('a'), words], false), slice('m2', [run('b')])])).toEqual([
    ['m1', ['a', 'words']],
    ['m2', ['b']],
  ]);
});

it('takes the next call only into the last run of work that still goes', () => {
  const live = (slices: MessageSlice[]) =>
    [...groupTurnSteps(slices, { pending: new Set(), open: true }).values()]
      .flat()
      .flatMap((step) => (step.type === 'group' ? [step.live] : []));
  expect(live([slice('m1', [read('a'), read('b')], false), slice('m2', [run('c'), run('d')], false)])).toEqual([
    false,
    true,
  ]);
  expect(live([slice('m1', [read('a')], false), slice('m2', [run('b')])])).toEqual([true]);
});
