/**
 * The turn model's standing (todo #467): calls with no outcome, a turn that waits on the viewer, child work, messages
 * another element stands for, and the standing the rows read.
 */
import { describe, expect, it } from 'vitest';
import type { TranscriptMessage } from '../../../../../src/transcript/view-model/transcript-message';
import { TurnCache } from '../../../../../src/transcript/view-model/turn/turn-cache';
import { assistant, bash, call, presented, prompt, sources, stamp, stamped, system, text, user } from './fixtures';
import { build, only, work, answer } from './build-turns-fixture';

describe('a call with no outcome', () => {
  const going = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
  const agent = call('Task', { description: 'x' }, { ...going, toolCallId: 'agent' });

  it('runs while its turn does', () => {
    const turn = only(build([user('u1'), assistant('a1', [agent])], { isRunning: true }));
    expect(turn).toMatchObject({ running: true, live: true });
    expect(turn.children[0]!.status).toBe('running');
  });

  it('claims no end once the session was killed', () => {
    const turn = only(build([user('u1'), assistant('a1', [agent])]));
    expect(turn).toMatchObject({ running: false, live: false });
    expect(turn.children[0]!.status).toBe('unknown');
  });

  it('can’t be going in an earlier turn without live step evidence', () => {
    const thread = (custom?: object) => [
      user('u1'),
      assistant('a1', [agent], custom),
      user('u2'),
      assistant('a2', [text('Hi')]),
    ];
    const live = (custom?: object) =>
      [...build(thread(custom), { isRunning: true }).turns.values()].map((turn) => turn.live);
    expect(live({ partSources: sources(1, presented({ state: 'cancelled' })) })).toEqual([false, true]);
    expect(live()).toEqual([false, true]);
  });

  it('still runs when the viewer wrote into the turn that goes on', () => {
    const same = (count: number) => ({ partSources: sources(count, presented({ state: 'running' })) });
    const steered = [user('u1'), assistant('a1', [agent], same(1)), user('u2')];
    expect(only(build(steered, { isRunning: true })).live).toBe(true);
    const went = build([...steered, assistant('a2', [text('Sure')], same(1))], { isRunning: true });
    expect([...went.turns.values()].map(({ running, live }) => [running, live])).toEqual([
      [false, true],
      [true, true],
    ]);
  });
});

describe('a turn that waits on the viewer', () => {
  const pendingWrite = call(
    'Write',
    { file_path: 'a', content: 'x' },
    { toolCallId: 'w', result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } },
  );
  const asked = [user('u1'), assistant('a1', [text('I will write it'), pendingWrite])];

  it('has not ended, though the thread reports itself idle', () => {
    const turn = only(build(asked, { pendingToolIds: new Set(['w']) }));
    expect(turn).toMatchObject({ running: true, needsYou: true, live: true });
  });

  it.each([
    ['is the turn that runs while the call itself has not arrived', true, [false, true]],
    // A background agent's request, whose call is in the history that isn't loaded.
    ['is no turn when nothing runs: the newest one has finished', false, [false, false]],
  ])('%s', (_name, isRunning, needsYou) => {
    const model = build([user('u1'), assistant('a1', [text('A')]), user('u2'), assistant('a2', [text('B')])], {
      pendingToolIds: new Set(['not-here']),
      isRunning,
    });
    expect([...model.turns.values()].map((turn) => turn.needsYou)).toEqual(needsYou);
  });

  it('is not the newest turn when the request is a background agent’s of an earlier one', () => {
    const agent = call('Task', {}, { messages: [assistant('n', [{ ...pendingWrite }])] as never });
    const model = build([user('u1'), assistant('a1', [agent]), user('u2'), assistant('a2', [text('B')])], {
      pendingToolIds: new Set(['w']),
    });
    expect([...model.turns.values()].map(({ running, needsYou }) => [running, needsYou])).toEqual([
      [false, false],
      [false, false],
    ]);
    expect([...model.turns.values()][0]!.children[0]!.status).toBe('awaiting-approval');
  });
});

describe('child work', () => {
  it('lists agents, delegated tasks and workflows, never monitors or commands', () => {
    const turn = only(
      build([
        user('u1'),
        assistant('a1', [
          call('Task', {}, { toolCallId: 'agent' }),
          call(
            'mcp__mainframe__delegate_task',
            {},
            { toolCallId: 'task', result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } },
          ),
          call('Workflow', {}, { toolCallId: 'flow' }),
          call('Monitor', {}),
          bash('sleep 60', { args: { command: 'sleep', run_in_background: true } }),
        ]),
      ]),
    );
    expect(turn.children).toEqual([
      {
        toolCallId: 'agent',
        kind: 'agent',
        status: 'success',
        call: { pending: false, open: false, failed: false, cancelled: false },
      },
      // Nothing says how a call with no outcome ended.
      { toolCallId: 'task', kind: 'agent', status: 'unknown' },
      { toolCallId: 'flow', kind: 'workflow', status: 'success' },
    ]);
  });
});

describe('messages another element stands for', () => {
  const skill = { skillName: 'plugin:design', path: '/s/SKILL.md', content: '# Design' };
  const result = (task: string) =>
    `<mainframe-task-result task="${task}" chat="child" status="completed">\nAll good\n</mainframe-task-result>`;
  const card = (toolCallId: string) =>
    call(
      'mcp__mainframe__delegate_task',
      {},
      { toolCallId, result: JSON.stringify({ taskId: 't1', childChatId: 'child', status: 'running' }) },
    );

  it("absorbs a skill's text into the call the daemon names", () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [call('Skill', { skill: 'design' }, { toolCallId: 'skill' })], stamped([stamp('u1', 'marker')])),
      system('s1', { skillLoaded: skill, turn: stamp('u1', 'marker', { absorbedBy: ['skill'] }) }),
      assistant('a2', [text('Done')], stamped([answer('u1')])),
    ]);
    only(model);
    expect([...model.absorbed]).toEqual(['s1']);
    expect(model.absorbedBy.get('s1')).toEqual(['skill']);
    expect(model.skills.get('skill')).toEqual(skill);
  });

  it('leaves a message no call shows alone', () => {
    const model = build([prompt('u1', 'u1'), system('s1', { skillLoaded: skill, turn: stamp('u1', 'marker') })]);
    expect(model.absorbed.size).toBe(0);
  });

  it('absorbs a task result into its card, and goes on with the turn it came in', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [card('card'), text('Started')], stamped([work('u1'), work('u1')])),
      prompt('r1', 'u1', { part: 1, absorbedBy: ['card'] }, result('t1')),
      assistant('a2', [bash('ls'), text('It is back')], stamped([work('u1', { part: 1 }), answer('u1', { part: 1 })])),
    ]);
    expect([...model.absorbed]).toEqual(['r1']);
    expect(model.taskResults.get('t1')).toBe('completed');
    expect(only(model).lastMessageId).toBe('a2');
    expect(model.slices.get('a1')).toMatchObject({ header: true, footer: false });
  });

  it('keeps a result whose card is outside the loaded window', () => {
    const model = build([
      prompt('r1', 'u1', { part: 1, absorbedBy: ['card'] }, result('t1')),
      assistant('a1', [text('It is back')], stamped([answer('u1', { part: 1 })])),
    ]);
    expect(model.absorbed.size).toBe(0);
  });
});

describe('a turn’s standing is part of what its rows read', () => {
  const going = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
  const codex = presented({ provider: 'codex', state: 'running' });

  it('changes when the run ends, though nothing else of the turn does', () => {
    const cache = new TurnCache();
    // Its only step is a marker, so neither its summary nor its children say anything.
    const messages = [
      user('u1'),
      assistant('a1', [call('Monitor', {}, going), text('Watching')], { partSources: sources(2, codex) }),
      user('u2'),
    ];
    const at = (isRunning: boolean) => only(build(messages, { isRunning, runAfter: null }, cache));
    expect(at(true).live).toBe(true);
    expect(at(false).live).toBe(false);
  });

  it('changes when the request turns out to be another turn’s', () => {
    const cache = new TurnCache();
    const agent = (messages: TranscriptMessage[]) =>
      call('Task', {}, { toolCallId: 'agent', messages, result: 'Async agent launched successfully.' } as never);
    const latest = [user('u2'), assistant('a2', [call('ExitPlanMode', {}, going)])];
    const thread = (nested: TranscriptMessage[]) => [user('u1'), assistant('a1', [agent(nested)]), ...latest];
    const options = { isRunning: true, pendingToolIds: new Set(['write']) };
    const needsYou = (nested: TranscriptMessage[]) =>
      [...build(thread(nested), options, cache).turns.values()].map((turn) => turn.needsYou);
    expect(needsYou([])).toEqual([false, true]);
    // The request turns out to be the background agent's.
    expect(needsYou([assistant('n', [call('Write', {}, { ...going, toolCallId: 'write' })])])).toEqual([false, false]);
  });
});
