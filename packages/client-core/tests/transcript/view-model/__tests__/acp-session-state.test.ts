/** Session-scoped updates land in `accumulator.session`, never in the timeline. */
import { describe, expect, it } from 'vitest';
import { SessionUpdateSchema } from '@qlan-ro/mainframe-types';
import { AcpItemAccumulator } from '../../../../src/transcript/view-model/acp-item-accumulator';

function applied(...updates: object[]) {
  const acc = new AcpItemAccumulator();
  const outcomes = updates.map((update) => acc.apply(SessionUpdateSchema.parse(update)).kind);
  expect(acc.entitiesInOrder).toEqual([]);
  return { session: acc.session, outcomes, acc };
}

const usage = (fields: object) => ({ sessionUpdate: 'usage_update', ...fields });
const plan = (planId: string, entries: string[]) => ({
  sessionUpdate: 'plan_update',
  plan: { type: 'items', planId, entries: entries.map((content) => ({ content, priority: 'low', status: 'pending' })) },
});

describe('usage', () => {
  it.each<[string, object[], object]>([
    ['merges fields sent apart', [usage({ used: 10 }), usage({ size: 100 })], { used: 10, size: 100 }],
    [
      'keeps cost when a later update omits it, and clears what is null',
      [usage({ used: 10, size: 100, cost: { amount: 0.5, currency: 'USD' } }), usage({ used: null })],
      { used: undefined, size: 100, cost: { amount: 0.5, currency: 'USD' } },
    ],
    ['patches metadata by key', [usage({ _meta: { a: 1, b: 2 } }), usage({ _meta: { a: null } })], { meta: { b: 2 } }],
  ])('%s', (_name, updates, expected) => {
    expect(applied(...updates).acc.latestUsage).toMatchObject(expected);
  });
});

it.each([
  ['idle with a null stop reason', { state: 'idle', stopReason: null }],
  ['idle with a future stop reason', { state: 'idle', stopReason: 'budget_exhausted' }],
  ['idle after an error', { state: 'idle', stopReason: 'error', error: { code: -32000, message: 'boom' } }],
  ['unknown', { state: 'unknown' }],
  ['a future state', { state: 'negotiating' }],
])('stores the latest foreground state: %s', (_name, fields) => {
  const update = { sessionUpdate: 'state_update', ...fields };
  expect(applied(update).acc.latestTurnState).toMatchObject(fields);
});

describe('plans, commands, configuration and info', () => {
  it('replaces a plan by its ID and ignores the removal of one it never saw', () => {
    const { session, outcomes } = applied(
      plan('p1', ['old']),
      plan('p2', ['other']),
      plan('p1', ['new']),
      { sessionUpdate: 'plan_removed', planId: 'p2' },
      { sessionUpdate: 'plan_removed', planId: 'never' },
    );
    expect([...session.plans.keys()]).toEqual(['p1']);
    expect(session.plans.get('p1')).toMatchObject({ entries: [{ content: 'new' }] });
    expect(outcomes).not.toContain('needs-replay');
  });

  it('replaces commands and configuration whole, and patches info', () => {
    const command = (name: string) => ({ type: 'command', name, description: name });
    const { session } = applied(
      { sessionUpdate: 'available_commands_update', availableCommands: [command('a'), command('b')] },
      { sessionUpdate: 'available_commands_update', availableCommands: [command('c')] },
      { sessionUpdate: 'config_option_update', configOptions: [] },
      { sessionUpdate: 'session_info_update', title: 'First', updatedAt: '2026-12-13T00:00:00Z' },
      { sessionUpdate: 'session_info_update', title: null },
    );
    expect(session.availableCommands?.map((entry) => entry.name)).toEqual(['c']);
    expect(session.configOptions).toEqual([]);
    expect(session.info).toMatchObject({ title: undefined, updatedAt: '2026-12-13T00:00:00Z' });
  });
});

describe('terminals and child sessions', () => {
  it('appends output chunks and lets an upsert replace the output', () => {
    const { session } = applied(
      { sessionUpdate: 'terminal_update', terminalId: 't', command: 'ls' },
      { sessionUpdate: 'terminal_output_chunk', terminalId: 't', data: 'YQ==' },
      { sessionUpdate: 'terminal_output_chunk', terminalId: 't', data: 'Yg==' },
    );
    expect(session.terminals.get('t')).toMatchObject({ command: 'ls', output: ['YQ==', 'Yg=='] });
    const replaced = applied(
      { sessionUpdate: 'terminal_output_chunk', terminalId: 't', data: 'YQ==' },
      { sessionUpdate: 'terminal_update', terminalId: 't', output: { data: 'eg==' }, exitStatus: { exitCode: 0 } },
    );
    expect(replaced.session.terminals.get('t')).toMatchObject({ output: ['eg=='], exitStatus: { exitCode: 0 } });
  });

  it('keeps the newest 64 KiB of a terminal at most, until an upsert replaces or clears it', () => {
    const bytes = (fill: string, size: number) => Buffer.alloc(size, fill);
    const chunk = (data: Buffer) => ({
      sessionUpdate: 'terminal_output_chunk',
      terminalId: 't',
      data: data.toString('base64'),
    });
    const kept = (session: { terminals: Map<string, { output: string[] }> }) =>
      Buffer.concat(session.terminals.get('t')!.output.map((data) => Buffer.from(data, 'base64')));
    const head = bytes('a', 40 * 1024 + 1);
    const tail = bytes('b', 40 * 1024);
    const { session, acc } = applied(chunk(head), chunk(tail));
    const held = kept(session);
    expect(held.length).toBeLessThanOrEqual(64 * 1024);
    expect(held.length).toBeGreaterThan(64 * 1024 - 3);
    expect(held.equals(Buffer.concat([head, tail]).subarray(-held.length))).toBe(true);
    acc.apply(
      SessionUpdateSchema.parse({ sessionUpdate: 'terminal_update', terminalId: 't', output: { data: 'eg==' } }),
    );
    expect(kept(acc.session).toString()).toBe('z');
    acc.apply(SessionUpdateSchema.parse({ sessionUpdate: 'terminal_update', terminalId: 't', output: null }));
    expect(acc.session.terminals.get('t')!.output).toEqual([]);
  });

  it('patches a child session, where a null state means unconfirmed', () => {
    const { session } = applied(
      { sessionUpdate: 'subagent_update', sessionId: 'child', title: 'Search', state: { state: 'running' } },
      { sessionUpdate: 'subagent_update', sessionId: 'child', state: null },
    );
    expect(session.subagents.get('child')).toMatchObject({ sessionId: 'child', title: 'Search', state: undefined });
  });
});

it('treats a notice and replay_complete as transient', () => {
  const { outcomes, session } = applied(
    { sessionUpdate: 'notice', severity: 'warning', title: 'Rate limited' },
    { sessionUpdate: 'replay_complete' },
  );
  expect(outcomes).toEqual(['ignored', 'ignored']);
  expect(session.state).toBeNull();
});
