import { expect, it } from 'vitest';
import type { BackgroundActivityTask, BackgroundTask } from '@qlan-ro/mainframe-types';
import type { SessionItem } from '@/features/sessions/view-model/chat-to-thread-custom';
import type { TurnChild, TurnModel } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import {
  NO_CHILDREN,
  childCounts,
  childState,
  liveChildren,
  sameLive,
  type ChildSources,
  type ChildState,
  type LiveChildren,
} from '../live-children';

const child = (overrides: Partial<TurnChild> = {}): TurnChild => ({
  toolCallId: 'call',
  kind: 'agent',
  status: 'success',
  ...overrides,
});
const task = (id: string, kind: BackgroundActivityTask['kind'] = 'agent'): BackgroundActivityTask => ({
  id,
  kind,
  description: id,
  startedAt: 1000,
});
const listed = (id: string, toolUseId: string, kind: BackgroundTask['kind'] = 'agent') =>
  ({ ...task(id, kind), toolUseId, status: 'running' }) as unknown as BackgroundTask;
const session = (status: string, custom: object = {}) =>
  ({ id: 'kid', custom: { delegation: { taskId: 't', role: 'review', status }, ...custom } }) as unknown as SessionItem;
const sources = (overrides: Partial<ChildSources> = {}): ChildSources => ({
  sessions: [],
  live: {},
  listed: [],
  listLive: true,
  runs: true,
  ...overrides,
});
const call = (over: object = {}) => ({ pending: false, open: false, failed: false, cancelled: false, ...over });

const agent = (over: object = {}, more: Partial<TurnChild> = {}) => child({ call: call(over), ...more });
const open = agent({ open: true });
const kid = child({ taskChatId: 'kid' });
const flow = child({ kind: 'workflow', workflowTaskId: 'w1' });
const unreturned = agent({ open: true }, { status: 'unknown' });
const ended = (status: string) => [{ ...listed('a', 'call'), status } as BackgroundTask];
const inSession = (status: string, custom: object = {}) => ({ sessions: [session(status, custom)] });

it.each<[string, TurnChild, Partial<ChildSources>, boolean, ChildState | undefined]>([
  ['an agent whose call is open', open, {}, true, 'running'],
  ['an agent whose call came back', agent(), {}, true, undefined],
  ['an open agent of a turn that ended', open, {}, false, undefined],
  ['an open agent of a session that ended', open, { runs: false }, true, undefined],
  ['an open agent of an ended turn the list still runs', open, { listed: [listed('bg', 'call')] }, false, 'running'],
  ['an agent with a call that waits for approval', agent({ pending: true }), {}, true, 'needs-you'],
  ['a returned agent the list still runs', agent(), { runs: false, listed: [listed('bg', 'call')] }, false, 'running'],
  ['the same, by a list out of date', agent(), { listed: [listed('bg', 'call')], listLive: false }, false, undefined],
  ['a returned agent beside another call’s task', agent(), { listed: [listed('bg', 'other')] }, false, undefined],
  ['a queued task', kid, inSession('queued'), false, 'queued'],
  ['a running task', kid, inSession('running'), false, 'running'],
  ['a waiting task', kid, inSession('waiting'), false, 'needs-you'],
  ['a task with a request', kid, inSession('running', { hasPending: true }), false, 'needs-you'],
  ['a task that waits on its own', kid, inSession('running', { delegatedWaiting: true }), false, 'needs-you'],
  ['a completed task', kid, inSession('completed'), false, undefined],
  ['a failed task', kid, inSession('failed'), false, undefined],
  ['a completed task whose chat was resumed', kid, inSession('completed', { isRunning: true }), false, 'running'],
  ['a cancelled task whose chat winds down', kid, inSession('cancelled', { isRunning: true }), false, undefined],
  ['a failed task whose chat winds down', kid, inSession('failed', { isRunning: true }), false, undefined],
  [
    'a listed task whose result came back',
    { ...kid, taskId: 't' },
    { ...inSession('running'), results: new Map([['t', 'failed']]) },
    true,
    undefined,
  ],
  ['a task whose chat is not listed', kid, {}, false, undefined],
  ['a workflow that runs', flow, { live: { w1: task('w1', 'workflow') } }, false, 'running'],
  ['a workflow that does not', flow, {}, false, undefined],
])('%s', (_what, given, known, turnLive, expected) =>
  expect(childState(given, sources(known), turnLive)).toBe(expected),
);

const model = (children: TurnChild[], taskResults: [string, string][] = []) =>
  ({
    turns: new Map([['t', { children, live: false, settledSteps: [] }]]),
    taskResults: new Map(taskResults),
  }) as unknown as TurnModel;
const delivered = model([{ ...kid, taskId: 't' }], [['t', 'failed']]);
const waited = model([child({ taskChatId: 'gone', taskStatus: 'failed' })]);

it.each<[string, TurnModel, Partial<ChildSources>, { failed?: boolean; unknown?: boolean; unplaced?: boolean }]>([
  ['a delegated task the list says failed', model([kid]), inSession('failed'), { failed: true }],
  ['a delegated task the list says completed', model([kid]), inSession('completed'), {}],
  ['a delivered failure over the list', delivered, inSession('completed'), { failed: true }],
  ['a failure the call waited for', waited, {}, { failed: true }],
  ['an agent whose task failed', model([agent()]), { listed: ended('failed') }, { failed: true }],
  ['the same, whose call says so itself', model([agent({ failed: true })]), { listed: ended('failed') }, {}],
  ['an agent whose task stopped', model([agent()]), { listed: ended('stopped') }, {}],
  ['an agent whose task completed', model([agent()]), { listed: ended('completed') }, {}],
  ['a call that never came back', model([unreturned]), { runs: false }, { unknown: true }],
  ['the same, with a task that stopped', model([unreturned]), { runs: false, listed: ended('stopped') }, {}],
  [
    'the same, with a task that failed',
    model([unreturned]),
    { runs: false, listed: ended('failed') },
    { failed: true },
  ],
  ['the same, with a task that runs', model([unreturned]), { runs: false, listed: ended('running') }, {}],
  ['the same, cancelled', model([agent({ open: true, cancelled: true }, { status: 'unknown' })]), { runs: false }, {}],
  ['a child that is no agent', model([child({ status: 'unknown' })]), { runs: false }, {}],
  ['an agent no call is known for yet', model([]), { live: { a: task('a') } }, { unplaced: true }],
  ['the same, before the list answered', model([]), { live: { a: task('a') }, listed: null }, { unplaced: true }],
  ['an agent the list places', model([]), { live: { a: task('a') }, listed: [listed('a', 'x')] }, {}],
  ['an agent on a list out of date', model([]), { listed: [listed('a', 'x')], listLive: false }, { unplaced: true }],
  ['a command on a list out of date', model([]), { listed: [listed('b', 'x', 'bash')], listLive: false }, {}],
])('%s: failed, of unknown end, or unplaced', (_what, turns, known, is) => {
  const { failed, unknown, unplacedAgents } = liveChildren(turns, sources(known));
  expect({ failed: [...failed], unknown: [...unknown], unplacedAgents }).toEqual({
    failed: is.failed ? ['call'] : [],
    unknown: is.unknown ? ['call'] : [],
    unplacedAgents: is.unplaced ?? false,
  });
});

it('maps running background commands to the call that started them', () => {
  const known = sources({ live: { b: task('b', 'bash') }, listed: [listed('b', 'shell-call', 'bash')] });
  const live = liveChildren(model([]), known);
  expect([...live.background]).toEqual([['shell-call', 1000]]);
  expect(live.byCall.size).toBe(0);
});

it('is another object once what is known of an end moved', () => {
  const knows = (...ids: string[]): LiveChildren => ({ ...NO_CHILDREN, unknown: new Set(ids) });
  expect([knows('a'), knows('b'), NO_CHILDREN].map((other) => sameLive(knows('a'), other))).toEqual([
    true,
    false,
    false,
  ]);
});

it('counts child work and the ones that wait on you, never the ones that run', () => {
  const byCall = new Map<string, ChildState>([
    ['a', 'running'],
    ['b', 'needs-you'],
    ['c', 'queued'],
  ]);
  const children = ['a', 'b', 'c', 'd'].map((toolCallId) => child({ toolCallId }));
  const live = { ...NO_CHILDREN, byCall };
  expect(childCounts([...children, { ...flow, toolCallId: 'w' }], live)).toEqual({
    who: '4 agents, 1 workflow',
    needsYou: 1,
  });
  expect(childCounts([], live)).toBeUndefined();
});
