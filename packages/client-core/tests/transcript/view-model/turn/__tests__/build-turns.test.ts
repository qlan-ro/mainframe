/**
 * The turn model as the daemon's turn stamps place it (todo #467). Which item is a
 * prompt, an answer or a retried step is the daemon's rule (its Rust tests own it);
 * these fixtures carry the stamps it would send, and check the model reads them.
 */
import { describe, expect, it } from 'vitest';
import { TurnCache } from '../../../../../src/transcript/view-model/turn/turn-cache';
import type { TurnModel } from '../../../../../src/transcript/view-model/turn/types';
import { assistant, bash, call, prompt, stamp, stamped, system, text, user } from './fixtures';
import { build, only, roles, work, answer } from './build-turns-fixture';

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

  it('folds completed skills and monitors but keeps questions visible', () => {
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
      work: ['Skill', 'Bash', 'Monitor'],
      markers: ['AskUserQuestion'],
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
      assistant(
        'a1',
        [call('EnterWorktree', { name: 'x' }), text('Hi')],
        stamped([stamp('u1', 'marker'), answer('u1')]),
      ),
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
