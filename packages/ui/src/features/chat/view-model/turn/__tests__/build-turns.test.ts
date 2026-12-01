/**
 * The turn model as the daemon's turn stamps place it (todo #467). Which item is a
 * prompt, an answer or a retried step is the daemon's rule (its Rust tests own it);
 * these fixtures carry the stamps it would send, and check the model reads them.
 */
import { describe, expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { buildTurns } from '../build-turns';
import { TurnCache } from '../turn-cache';
import type { TurnModel, TurnScope, TurnUnit } from '../types';
import {
  assistant,
  bash,
  call,
  presented,
  prompt,
  scope,
  sources,
  stamp,
  stamped,
  system,
  text,
  user,
} from './fixtures';

const build = (messages: ThreadMessage[], options: Partial<TurnScope> = {}, cache?: TurnCache) =>
  buildTurns(messages, scope(options), cache);
const only = (model: TurnModel) => {
  expect(model.turns.size).toBe(1);
  return [...model.turns.values()][0]!;
};
const label = ({ part }: TurnUnit) =>
  part.type === 'tool-call' ? part.toolName : part.type === 'text' ? part.text : part.type;
const roles = (model: TurnModel, id: string) => {
  const slice = model.slices.get(id)!;
  return { work: slice.work.map(label), markers: slice.markers.map(label), answer: slice.answer.map(label) };
};
const work = (turn: string, more = {}) => stamp(turn, 'work', more);
const answer = (turn: string, more = {}) => stamp(turn, 'answer', more);

describe('what a turn is', () => {
  it('ends at a prompt that opens the next turn', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [bash('ls'), text('Done')], stamped([work('u1'), answer('u1')])),
      prompt('u2', 'u2'),
      assistant('a2', [text('Hi')], stamped([answer('u2')])),
    ]);
    expect(model.turns.size).toBe(2);
    expect([...model.turns.values()].map((turn) => turn.hasWork)).toEqual([true, false]);
  });

  it('opens one where a reply is stamped with another turn, with no prompt before it', () => {
    // A compaction or a provider switch leads the turn after it.
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [text('A')], stamped([answer('u1')])),
      system('s1', { providerSwitch: {}, turn: stamp('s1', 'marker') }),
      assistant('a2', [text('B')], stamped([answer('s1')])),
    ]);
    expect(model.turns.size).toBe(2);
  });

  it('keeps one work row across a compaction the turn kept', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [bash('one')], stamped([work('u1')])),
      system('s1', { isCompacted: true, turn: stamp('u1', 'marker') }),
      assistant('a2', [bash('two'), text('Done')], stamped([work('u1'), answer('u1')])),
    ]);
    only(model);
    expect(model.slices.get('a1')).toMatchObject({ header: true, footer: false });
    expect(model.slices.get('a2')).toMatchObject({ header: false, footer: true });
  });

  it('does not let a queued prompt end the running turn', () => {
    const model = build(
      [prompt('u1', 'u1'), assistant('a1', [bash('ls')], stamped([work('u1')])), user('q1', 'next', { queued: true })],
      { isRunning: true },
    );
    expect(only(model).running).toBe(true);
    expect(model.runningKey).toBe(only(model).key);
  });
});

describe('the parts of a turn', () => {
  const follows = (model: TurnModel) => [...model.slices.values()].map((slice) => [slice.messageId, slice.follows]);

  it('goes on through a steered prompt or a delivered result, whose reply opens the next part', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [bash('ls')], stamped([work('u1')])),
      prompt('s1', 'u1', { part: 1 }, 'Also this', { steered: true }),
      assistant('a2', [bash('pwd'), text('Done')], stamped([work('u1', { part: 1 }), answer('u1', { part: 1 })])),
    ]);
    expect(only(model).lastMessageId).toBe('a2');
    expect(follows(model)).toEqual([
      ['a1', false],
      ['a2', false],
    ]);
  });

  it('follows on from the message before in the same part', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [bash('ls')], stamped([work('u1')])),
      assistant('a2', [bash('pwd')], stamped([work('u1')])),
      assistant('a3', [text('Done')], stamped([answer('u1')])),
    ]);
    expect(follows(model)).toEqual([
      ['a1', false],
      ['a2', true],
      ['a3', true],
    ]);
  });

  it('says what woke the agent once, where its background reply starts a part', () => {
    const event = { hiddenPromptEvent: 'Tests finished' };
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [bash('ls')], stamped([work('u1')])),
      assistant('a2', [bash('pwd')], stamped([work('u1', { part: 1 })], event)),
      assistant('a3', [text('All green')], stamped([answer('u1', { part: 1 })], event)),
    ]);
    expect([...model.slices.values()].map((slice) => slice.hiddenPromptEvent)).toEqual([
      undefined,
      'Tests finished',
      undefined,
    ]);
    expect(follows(model)).toEqual([
      ['a1', false],
      ['a2', false],
      ['a3', true],
    ]);
    // A window that opens on the background reply still says what woke the agent.
    const windowed = build([assistant('a2', [bash('pwd')], stamped([work('u1', { part: 1 })], event))]);
    expect(windowed.slices.get('a2')?.hiddenPromptEvent).toBe('Tests finished');
  });
});

describe('steps, markers and the answer', () => {
  it('answers with what the stamps call the answer once the turn has ended', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant(
        'a1',
        [text('Looking'), bash('ls'), text('Now the fix'), call('Edit', { file_path: 'a' }), text('Fixed.')],
        stamped([work('u1'), work('u1'), work('u1'), work('u1'), answer('u1')]),
      ),
    ]);
    expect(roles(model, 'a1')).toEqual({
      work: ['Looking', 'Bash', 'Now the fix', 'Edit'],
      markers: [],
      answer: ['Fixed.'],
    });
  });

  it('takes event tools and questions out of the work', () => {
    const marker = stamp('u1', 'marker');
    const model = build([
      prompt('u1', 'u1'),
      assistant(
        'a1',
        [call('Skill', { skill: 'x' }), bash('ls'), call('AskUserQuestion', {}), call('Monitor', {}), text('Done')],
        stamped([marker, work('u1'), marker, marker, answer('u1')]),
      ),
    ]);
    expect(roles(model, 'a1')).toEqual({
      work: ['Bash'],
      markers: ['Skill', 'AskUserQuestion', 'Monitor'],
      answer: ['Done'],
    });
  });

  it('reads the role the stamp gives while the turn runs', () => {
    const messages = [
      prompt('u1', 'u1'),
      assistant('a1', [text('Checking'), bash('ls')], stamped([answer('u1', { liveRole: 'work' }), work('u1')])),
    ];
    expect(roles(build(messages, { isRunning: true }), 'a1')).toEqual({
      work: ['Checking', 'Bash'],
      markers: [],
      answer: [],
    });
    expect(roles(build(messages), 'a1')).toEqual({ work: ['Bash'], markers: [], answer: ['Checking'] });
  });

  it('has no work row for a plain reply, nor for one with markers alone', () => {
    const plain = build([prompt('u1', 'u1'), assistant('a1', [text('Hi')], stamped([answer('u1')]))]);
    expect(only(plain).hasWork).toBe(false);
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [call('Skill', { skill: 'x' }), text('Hi')], stamped([stamp('u1', 'marker'), answer('u1')])),
    ]);
    expect(only(model).hasWork).toBe(false);
    expect(model.slices.get('a1')!.header).toBe(false);
  });
});

describe('what the footer reads', () => {
  const facts = { durationMs: 72_000, costUsd: 0.75, end: 'finished' } as const;

  it('reads the time, cost and end from the turn’s first item: its prompt', () => {
    const turn = only(
      build([
        prompt('u1', 'u1', { facts }),
        assistant('a1', [bash('ls'), text('ok')], stamped([work('u1'), answer('u1')])),
      ]),
    );
    expect(turn).toMatchObject({ durationMs: 72_000, costUsd: 0.75, ended: 'finished', lastMessageId: 'a1' });
  });

  it('reads them from its own first item when nothing leads it', () => {
    const turn = only(build([assistant('a1', [text('ok')], stamped([answer('a1', { facts })]))]));
    expect(turn).toMatchObject({ durationMs: 72_000, costUsd: 0.75, ended: 'finished' });
  });

  it('reads the row’s facts for a turn whose first item the window cut', () => {
    const rows = new Map([['turn:u1', { facts }]]);
    const turn = only(build([assistant('a1', [text('ok')], stamped([answer('u1')]))], { rows }));
    expect(turn).toMatchObject({ durationMs: 72_000, ended: 'finished' });
  });

  it('reads each sub-agent round’s own end, where a round opens with no prompt message', () => {
    // A sub-agent's items keep the parent turn's id; `round` tells its rounds apart, and each round's first item
    // carries that round's facts.
    const model = build([
      assistant(
        'r1',
        [bash('ls'), text('Done')],
        stamped([work('p', { round: 0, facts: { end: 'finished' } }), answer('p', { round: 0 })]),
      ),
      assistant('r2', [bash('make', { isError: true })], stamped([work('p', { round: 1, facts: { end: 'error' } })])),
    ]);
    expect([...model.turns.values()].map((turn) => turn.ended)).toEqual(['finished', 'error']);
  });

  it('shows no time while the turn runs', () => {
    const turn = only(
      build([prompt('u1', 'u1', { facts }), assistant('a1', [bash('ls')], stamped([work('u1')]))], {
        isRunning: true,
      }),
    );
    expect(turn.durationMs).toBeUndefined();
  });

  it('takes the end the daemon re-sends on the prompt when the turn ends', () => {
    const cache = new TurnCache();
    const reply = assistant('a1', [text('ok')], stamped([answer('u1')]));
    expect(only(build([prompt('u1', 'u1'), reply], {}, cache)).ended).toBeUndefined();
    expect(only(build([prompt('u1', 'u1', { facts }), reply], {}, cache)).ended).toBe('finished');
  });
});

describe('failed steps', () => {
  const fail = { isError: true } as const;

  it('lists the steps the daemon stamped failed or retried', () => {
    const turn = only(
      build([
        prompt('u1', 'u1'),
        assistant(
          'a1',
          [
            bash('vitest', { ...fail, toolCallId: 'retried' }),
            bash('vitest'),
            bash('lint', { ...fail, toolCallId: 'failed' }),
            text('ok'),
          ],
          stamped([work('u1', { outcome: 'retried' }), work('u1'), work('u1', { outcome: 'failed' }), answer('u1')]),
        ),
      ]),
    );
    expect(turn.failed).toEqual(['failed']);
    expect(turn.retried).toEqual(['retried']);
  });
});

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
    expect(turn.summary).toBe('ran 1 command');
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
    const agent = (messages: ThreadMessage[]) =>
      call('Task', {}, { toolCallId: 'agent', messages, result: 'Async agent launched successfully.' } as never);
    const latest = [user('u2'), assistant('a2', [call('ExitPlanMode', {}, going)])];
    const thread = (nested: ThreadMessage[]) => [user('u1'), assistant('a1', [agent(nested)]), ...latest];
    const options = { isRunning: true, pendingToolIds: new Set(['write']) };
    const needsYou = (nested: ThreadMessage[]) =>
      [...build(thread(nested), options, cache).turns.values()].map((turn) => turn.needsYou);
    expect(needsYou([])).toEqual([false, true]);
    // The request turns out to be the background agent's.
    expect(needsYou([assistant('n', [call('Write', {}, { ...going, toolCallId: 'write' })])])).toEqual([false, false]);
  });
});

describe('identity across streamed chunks', () => {
  it('keeps every untouched turn, slice and unit object', () => {
    const cache = new TurnCache();
    const first = [
      prompt('u1', 'u1'),
      assistant('a1', [bash('ls', { toolCallId: 'x' }), text('One')], stamped([work('u1'), answer('u1')])),
      prompt('u2', 'u2'),
    ];
    const step = bash('pwd', { toolCallId: 'y' });
    // Each chunk is a new conversion: the stamps are equal objects, not the same ones.
    const chunk = (value: string) => [
      ...first,
      assistant('a2', [step, text(value)], stamped([work('u2'), answer('u2')])),
    ];
    const before = build(chunk('Str'), { isRunning: true }, cache);
    const after = build(chunk('Streaming'), { isRunning: true }, cache);
    const [settled, live] = [...before.turns.keys()] as [string, string];
    expect(after.turns.get(settled)).toBe(before.turns.get(settled));
    expect(after.slices.get('a1')).toBe(before.slices.get('a1'));
    expect(after.turns.get(live)).toBe(before.turns.get(live));
    expect(after.slices.get('a2')!.work[0]).toBe(before.slices.get('a2')!.work[0]);
    expect(after.slices.get('a2')!.answer[0]).not.toBe(before.slices.get('a2')!.answer[0]);
    expect(after.slices.get('a2')!.answer[0]!.key).toBe(before.slices.get('a2')!.answer[0]!.key);
  });

  it('gives a step whose stamp changed a new unit', () => {
    const cache = new TurnCache();
    const fail = bash('vitest', { isError: true, toolCallId: 'bad' });
    const at = (outcome: 'failed' | 'retried') =>
      build([prompt('u1', 'u1'), assistant('a1', [fail], stamped([work('u1', { outcome })]))], {}, cache);
    const failed = at('failed');
    const retried = at('retried');
    expect(only(retried).retried).toEqual(['bad']);
    expect(retried.slices.get('a1')!.work[0]).not.toBe(failed.slices.get('a1')!.work[0]);
  });
});

describe('work that outlived its turn', () => {
  const agent = call('Task', { description: 'Review' }, { toolCallId: 'agent', result: 'Async agent launched' });

  it('places an end on the launching call’s turn, though a turn of the viewer’s came between', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [agent, text('Started')], stamped([work('u1'), answer('u1')])),
      prompt('u2', 'u2'),
      assistant('a2', [text('4')], stamped([answer('u2')])),
      assistant('h1', [text('Done')], {
        hiddenPromptEvent: 'Background task finished',
        ...stamped([answer('h1', { completes: [{ call: 'agent', status: 'failed' }] })]),
      }),
    ]);
    expect([...model.turns.keys()]).toHaveLength(3);
    const end = model.completions.get('agent')!;
    expect(end.status).toBe('failed');
    expect(end.turnKey).toBe(model.slices.get('a1')!.turnKey);
    expect(model.slices.get('h1')!.opens).toEqual([{ call: 'agent', status: 'failed' }]);
  });

  it('keeps a turn a notification came in whole: no opener, the end under its launch', () => {
    const command = call(
      'Bash',
      { command: 'npm run dev', run_in_background: true },
      { toolCallId: 'bg', result: 'Command running in background with ID: task-2' },
    );
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [command], stamped([work('u1')])),
      // The reply after the notification goes on in the same turn and carries the end, with no hidden prompt.
      assistant(
        'a2',
        [text('It is up.')],
        stamped([answer('u1', { completes: [{ call: 'bg', status: 'completed' }] })]),
      ),
    ]);
    expect(model.turns.size).toBe(1);
    expect(model.slices.get('a2')!.opens).toBeUndefined();
    expect(model.slices.get('a2')!.turnKey).toBe(model.slices.get('a1')!.turnKey);
    expect(model.completions.get('bg')).toMatchObject({
      status: 'completed',
      turnKey: model.slices.get('a1')!.turnKey,
    });
  });

  it('keeps the completions map while a streamed update changes none of its ends', () => {
    const cache = new TurnCache();
    const base = [
      prompt('u1', 'u1'),
      assistant('a1', [agent, text('Started')], stamped([work('u1'), answer('u1')])),
      prompt('r1', 'r1', { completes: [{ call: 'agent', status: 'completed' }] }),
    ];
    const first = build([...base, assistant('a2', [text('In')], stamped([answer('r1')]))], {}, cache);
    const next = build([...base, assistant('a2', [text('In, and')], stamped([answer('r1')]))], {}, cache);
    expect(next.completions).toBe(first.completions);
  });

  it('opens a turn at a delivered result', () => {
    const model = build([
      prompt('u1', 'u1'),
      assistant('a1', [text('Started')], stamped([answer('u1')])),
      prompt('r1', 'r1', { completes: [{ call: 'task', status: 'completed' }] }),
      assistant('a2', [text('In.')], stamped([answer('r1')])),
    ]);
    expect(model.turns.size).toBe(2);
    expect(model.completions.get('task')).toEqual({ status: 'completed' });
  });

  it('keeps a sub-agent’s round in one draft when a result is delivered to it', () => {
    const model = build([
      assistant('s1', [bash('ls')], stamped([work('p', { round: 0 })])),
      prompt('r1', 'r1', { turn: 'r1', round: 0 }),
      assistant('s2', [text('Got it')], stamped([answer('r1', { round: 0 })])),
    ]);
    expect(model.turns.size).toBe(1);
  });
});
