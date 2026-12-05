import { describe, expect, it } from 'vitest';
import { buildTurnPresentation } from '../build-turn-presentation';
import { activityMemberIdentity } from '../build-activity-groups';
import { call, context, final, message, scope, source, text, user, work } from './fixtures';
import type { TurnPresentation } from '../turn-types';

const first = (model: TurnPresentation) => [...model.turns.values()][0]!;
const commentary = (id: string, value = 'Looking') =>
  text(value, [source(id, { phase: 'commentary' })], { itemId: id, key: JSON.stringify([id, 0]) });

describe('folding a provider turn', () => {
  const messages = (finalPatch: Parameters<typeof final>[1] = {}, provider = 'codex') => [
    user('u'),
    message(
      'm1',
      [commentary('c1'), work('t1', 'Read', { file_path: 'src/a.ts' })].map((block) => block),
    ),
    message('m2', [final('Done.', { provider, ...finalPatch })]),
  ];

  it('is available once Codex says the answer is final, and keeps the answer outside the work', () => {
    const model = buildTurnPresentation(messages(), scope);

    expect(first(model).available).toBe(true);
    const units = model.messagesById.get('m1')!.units;
    expect(units.map((unit) => unit.work)).toEqual([true, true]);
    expect(model.messagesById.get('m2')!.units[0]).toMatchObject({ final: true, work: false });
  });

  it('lets Codex fold while its final answer still streams, but Claude only on confirmed success', () => {
    const streaming = { state: 'running' as const };

    expect(first(buildTurnPresentation(messages(streaming), scope)).available).toBe(true);
    const claude = (patch: object) =>
      buildTurnPresentation(
        [
          user('u'),
          message('m1', [text('Looking', [source('c1', { provider: 'claude', phase: 'commentary' })])]),
          message('m2', [final('Done.', { provider: 'claude', ...patch })]),
        ],
        scope,
      );
    expect(first(claude({ state: 'running' })).available).toBe(false);
    expect(first(claude({})).available).toBe(true);
  });

  it.each(['cancelled', 'failed', 'invalid'] as const)('keeps %s work open and flags it unsafe', (state) => {
    const model = buildTurnPresentation(messages({ state }), scope);

    expect(first(model).unsafe).toBe(true);
    expect(first(model).invalid).toBe(state === 'invalid');
  });

  it('never infers a fold for a turn it cannot identify, so metadata-free chats stay fully visible', () => {
    const plain = [
      user('u'),
      message('m1', [text('Looking'), call('t1', 'Read', { file_path: 'a.ts' })]),
      message('m2', [text('Done.')]),
    ];
    const model = buildTurnPresentation(plain, scope);

    expect(model.turns.size).toBe(0);
    expect(model.messagesById.get('m1')!.units.every((unit) => !unit.work)).toBe(true);
  });

  it('does not join across an interrupting user message', () => {
    const model = buildTurnPresentation(
      [message('m1', [work('t1', 'Read', { file_path: 'a.ts' })]), user('steer'), message('m2', [final('Done.')])],
      scope,
    );

    expect(first(model).unsafe).toBe(true);
  });

  it('protects what must stay reachable: a plan card, a pending approval, an unknown state', () => {
    const model = buildTurnPresentation(
      [
        message('m1', [
          call('plan', 'ExitPlanMode', {}, 'completed', { sources: [source('plan')] }),
          call('wait', 'Bash', { command: 'ls' }, 'in_progress', { sources: [source('wait')] }),
          work('t1', 'Read', { file_path: 'a.ts' }),
        ]),
        message('m2', [final('Done.')]),
      ],
      { ...scope, pendingToolIds: new Set(['wait']) },
    );

    const units = model.messagesById.get('m1')!.units;
    expect(units.map((unit) => [unit.protected, unit.work])).toEqual([
      [true, false],
      [true, false],
      [false, true],
    ]);
  });

  it('keeps a running subagent from folding the turn', () => {
    const agent = {
      type: 'task_group',
      agentId: 'agent',
      taskArgs: {},
      calls: [],
      compact: { status: 'in_progress', sources: [source('agent')] },
    } as never;
    const model = buildTurnPresentation(
      [message('m1', [agent, work('t1', 'Read', { file_path: 'a.ts' })]), message('m2', [final('Done.')])],
      scope,
    );

    expect(first(model).activeAgent).toBe(true);
  });

  it('reads provider timing only when it is consistent', () => {
    const timed = buildTurnPresentation(
      [
        message('m1', [text('Looking', [source('c1', { phase: 'commentary', timing: { startedAtMs: 1000 } })])]),
        message('m2', [final('Done.', { timing: { completedAtMs: 4000, durationMs: 3000 } })]),
      ],
      scope,
      10_000,
    );
    expect(first(timed).timing).toEqual({ startedAtMs: 1000, completedAtMs: 4000, durationMs: 3000 });
    const future = buildTurnPresentation(
      [message('m2', [final('Done.', { timing: { completedAtMs: 99_999 } })])],
      scope,
      10_000,
    );
    expect(first(future).timing).toBeUndefined();
  });
});

describe('grouping activity across a turn', () => {
  it("draws one group for a whole turn's work across messages, owned by the first message", () => {
    const model = buildTurnPresentation(
      [
        user('u'),
        message('m1', [work('t1', 'Read', { file_path: 'src/a.ts' })]),
        message('m2', [work('t2', 'Edit', { file_path: 'src/a.ts' })]),
        message('m3', [final('Done.')]),
      ],
      scope,
    );

    expect(model.messagesById.get('m1')!.units).toHaveLength(1);
    expect(model.messagesById.get('m1')!.units[0]!.activity!.members).toHaveLength(2);
    expect(model.messagesById.get('m2')!.units).toHaveLength(0);
    expect(model.unitOf.get(model.messagesById.get('m1')!.units[0]!.activity!.members[1]!.key)).toBe(
      model.messagesById.get('m1')!.units[0],
    );
  });

  it('falls back to a group per message when the daemon sent no provider turn', () => {
    const model = buildTurnPresentation(
      [
        message('m1', [call('t1', 'Read', { file_path: 'a.ts' }), call('t2', 'Read', { file_path: 'b.ts' })]),
        message('m2', [call('t3', 'Edit', { file_path: 'a.ts' })]),
      ],
      scope,
    );

    expect(model.messagesById.get('m1')!.units).toHaveLength(1);
    expect(model.messagesById.get('m1')!.units[0]!.activity!.members).toHaveLength(2);
    expect(model.messagesById.get('m2')!.units).toHaveLength(1);
  });

  it('marks the open tail active from the chat running when there is no provider turn, and no earlier group', () => {
    const model = buildTurnPresentation(
      [
        message('m1', [
          call('t1', 'Read', { file_path: 'a.ts' }),
          text('Next.'),
          call('t2', 'Bash', { command: 'ls' }, 'in_progress'),
        ]),
      ],
      { ...scope, isRunning: true },
    );

    const groups = model.messagesById.get('m1')!.units.filter((unit) => unit.activity);
    expect(groups.map((unit) => unit.activity!.group.active)).toEqual([false, true]);
  });

  it('gives a call with no lifecycle in a running turn the running state, and settles it once the chat idles', () => {
    const open = call('t1', 'Bash', { command: 'ls' }, undefined);
    const running = buildTurnPresentation([message('m1', [open])], { ...scope, isRunning: true });
    const idle = buildTurnPresentation([message('m1', [open])], scope);

    expect(running.messagesById.get('m1')!.units[0]!.activity!.group.active).toBe(true);
    expect(idle.messagesById.get('m1')!.units[0]!.activity!.group.active).toBe(false);
  });

  it('slices a text block the provider split into commentary and a final answer', () => {
    const body = 'Checking. All done.';
    const block = text(body, [
      source('s1', { phase: 'commentary' }, [0, 10]),
      { ...source('s2', { phase: 'final_answer', finalEligible: true }, [10, body.length]) },
    ]);
    const model = buildTurnPresentation([message('m1', [block])], scope);

    const units = model.messagesById.get('m1')!.units;
    expect(units.map((unit) => unit.part.type === 'text' && unit.part.text)).toEqual(['Checking. ', 'All done.']);
    expect(units.map((unit) => [unit.work, unit.final])).toEqual([
      [true, false],
      [false, true],
    ]);
  });

  it('does not treat an unmessaged system row as part of a turn, and splits groups at it', () => {
    const model = buildTurnPresentation(
      [
        message('m1', [work('t1', 'Read', { file_path: 'a.ts' })]),
        message('sys', [], 'system'),
        message('m2', [work('t2', 'Read', { file_path: 'b.ts' })]),
      ],
      scope,
    );

    expect(first(model).unsafe).toBe(true);
    expect(model.messagesById.get('m1')!.units).toHaveLength(1);
    expect(model.messagesById.get('m2')!.units).toHaveLength(1);
  });
});

describe('a turn that is only partly loaded', () => {
  const older = message('m1', [work('t1', 'Read', { file_path: 'src/a.ts' })]);
  const newer = message('m2', [work('t2', 'Read', { file_path: 'src/b.ts' })]);
  const answer = message('m3', [final('Done.')]);

  it('groups and folds what is loaded, with no header for work that is not there', () => {
    const tail = buildTurnPresentation([answer], scope);
    expect(tail.turns.size).toBe(1);
    expect(first(tail).available).toBe(false);

    const partial = buildTurnPresentation([newer, answer], scope);
    expect(first(partial).available).toBe(true);
    expect(partial.messagesById.get('m2')!.units[0]!.activity!.members).toHaveLength(1);
  });

  it('keeps the identity of a call, and so what was opened, when an older page loads in front of it', () => {
    const before = buildTurnPresentation([newer, answer], scope);
    const after = buildTurnPresentation([older, newer, answer], scope);

    const identityBefore = activityMemberIdentity(before.messagesById.get('m2')!.units[0]!.activity!.members[0]!);
    const members = after.messagesById.get('m1')!.units[0]!.activity!.members;
    expect(members.map(activityMemberIdentity)).toContain(identityBefore);
    expect(after.messagesById.get('m2')!.units).toHaveLength(0);
    expect(first(after).innerKeys).toContain(identityBefore);
  });

  it('keeps unit keys stable when earlier blocks of the same message arrive later', () => {
    const tool2 = work('t2', 'Edit', { file_path: 'src/b.ts' });
    const lateOnly = message('m1', [tool2]);
    const whole = message('m1', [work('t1', 'Read', { file_path: 'src/a.ts' }), tool2]);

    const keyOf = (messages: ReturnType<typeof message>[]) =>
      buildTurnPresentation(messages, scope)
        .sourcesByMessage.get('m1')!
        .find((unit) => unit.part.type === 'tool-call' && unit.part.toolCallId === 't2')!.key;
    expect(keyOf([lateOnly])).toBe(keyOf([whole]));
  });

  it('does not mistake a repeated turn id in another chat or subagent for the same turn', () => {
    const here = buildTurnPresentation([newer], scope);
    const nested = buildTurnPresentation([newer], { ...scope, ancestors: ['agent'] });

    expect([...here.turns.keys()][0]).not.toBe([...nested.turns.keys()][0]);
  });
});
