/**
 * The turn model across streamed chunks and for work that outlived its turn (todo #467): untouched objects keep their
 * identity, and late ends land on the launching call's turn.
 */
import { describe, expect, it } from 'vitest';
import { TurnCache } from '../../../../../src/transcript/view-model/turn/turn-cache';
import { assistant, bash, call, prompt, stamped, text } from './fixtures';
import { build, only, work, answer } from './build-turns-fixture';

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

  it('links no end again while a streamed chunk grows only the text of the turn that launched the work', () => {
    const cache = new TurnCache();
    // Untouched messages and parts keep their objects across chunks, as the projector hands them.
    const base = [
      prompt('u1', 'u1'),
      assistant('a1', [agent, text('Started')], stamped([work('u1'), answer('u1')])),
      prompt('r1', 'r1', { completes: [{ call: 'agent', status: 'completed' }] }),
    ];
    const list = bash('ls', { toolCallId: 'ls' });
    const chunk = (value: string) => [
      ...base,
      assistant('a2', [list, text(value)], stamped([work('r1'), answer('r1')])),
    ];
    build(chunk('In'), { isRunning: true }, cache);
    const linked = cache.linked;
    build(chunk('In, and'), { isRunning: true }, cache);
    expect(cache.linked).toBe(linked);
    // A new call is a launch change: the ends are linked again, to the same result.
    const more = chunk('In, and on');
    more.push(assistant('a3', [bash('pwd', { toolCallId: 'pwd' })], stamped([work('r1')])));
    const after = build(more, { isRunning: true }, cache);
    expect(cache.linked).not.toBe(linked);
    expect(after.completions).toBe(linked!.result);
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
