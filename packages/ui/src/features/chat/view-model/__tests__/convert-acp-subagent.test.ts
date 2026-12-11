/** A sub-agent's flat items → the transcript its `Task` card carries. */
import { expect, it } from 'vitest';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { groupSteps } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import { messageUnits } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units';
import { scope, stamp } from '@qlan-ro/mainframe-client-core/test/turn-fixtures';
import { normalizeMessages } from '../aui-bridge';
import { call, convert, image, message, text, textPart, thought } from './acp-items';

it('nests every step of an agent in its card, named uniquely, with each call’s own facts', () => {
  const inTask = { parentToolCallId: 'task' };
  const codex = { commandActions: [{ type: 'unknown', command: 'custom' }], reportedDurationMs: 1234 };
  const timing = { startedAt: 1790899200323, completedAt: 1790899201456 };
  const rawInput = { description: 'Investigate', prompt: 'find the flake' };
  const items = [
    call('task', { containerId: 'parent', subagent: true, toolCallTiming: { startedAt: 1790899200123 } }, { rawInput }),
    message('m1', [text('first'), image('AA'), text('last')], inTask),
    thought('th1', 'hm', inTask),
    call('s1', { ...inTask, subagent: true, toolCallTiming: { startedAt: 1790899200223 } }),
    call(
      'deep',
      { parentToolCallId: 's1', toolCallTiming: timing, commandExecution: codex },
      { title: 'Grep', status: 'failed' },
    ),
  ];
  const deep = {
    toolCallId: 'deep',
    toolName: 'Grep',
    result: '',
    isError: true,
    timing,
    providerMetadata: { codex, mainframe: { acpStatus: 'failed' } },
  };
  expect(convert(items)).toMatchObject([
    {
      id: 'parent',
      content: [
        {
          type: 'tool-call',
          toolCallId: 'task',
          toolName: 'Task',
          args: rawInput,
          result: '',
          timing: { startedAt: 1790899200123 },
          messages: [
            { role: 'user', id: 'task:prompt', content: [text('find the flake')] },
            {
              role: 'assistant',
              id: 'task:transcript',
              content: [
                textPart('m1', 'first'),
                { type: 'image', image: 'data:image/png;base64,AA' },
                textPart('m1', 'last'),
                { type: 'reasoning', text: 'hm' },
                {
                  toolCallId: 's1',
                  toolName: 'Task',
                  timing: { startedAt: 1790899200223 },
                  messages: [{ id: 's1:transcript', content: [deep] }],
                },
              ],
              metadata: { custom: { mainframe: { partKeys: ['m1#0', 'm1#1', 'm1#2', 'th1#thought', 's1#call'] } } },
            },
          ],
        },
      ],
    },
  ]);
});

it('links steps by wire ID, and leaves a resumed agent’s records on the resume call under their own IDs', () => {
  const agent = (id: string) => call(`tool:${id}`, { containerId: 'parent', subagent: true, sourceToolCallId: id });
  const inLaunch = { containerId: 'launch', parentToolCallId: 'tool:launch' };
  const messages = convert([
    agent('launch'),
    agent('idle'),
    agent('resume'),
    call('tool:child', { ...inLaunch, sourceToolCallId: 'child' }),
    message('message:0:task:launch', 'Nested answer', inLaunch),
    message('message:0:top:uuid', 'Step', { containerId: 'uuid', parentToolCallId: 'tool:resume' }),
  ]);
  expect(normalizeMessages(messages)).toMatchObject([
    {
      id: 'parent',
      content: [
        {
          toolCallId: 'launch',
          messages: [{ id: 'tool:launch:transcript', content: [{ toolCallId: 'child' }, text('Nested answer')] }],
        },
        { toolCallId: 'idle', messages: [] },
        { toolCallId: 'resume', messages: [{ id: 'uuid', content: [text('Step')] }] },
      ],
    },
  ]);
});

// A Codex card reopened inside one parent turn (`sendInput`, `resumeAgent`) with no prompt between its rounds
// (todo #467): its steps keep the parent turn's `id`, and the daemon's `round` tells the rounds apart.
it('draws each promptless round of a Codex card as a turn of its own, its calls never grouped with the next’s', () => {
  const inRound = (round: number, more: Partial<TurnItemMeta> = {}) => ({
    containerId: 'p',
    parentToolCallId: 'tool:p',
    turn: stamp('u1', 'work', { round, ...more }),
  });
  const codexAgent = { containerId: 'a1', subagent: true, sourceToolCallId: 'p', turn: stamp('u1', 'work') };
  const [reply] = normalizeMessages(
    convert([
      call('tool:p', codexAgent, { title: 'CollabAgent', rawInput: { prompt: 'look' } }),
      call('c1', inRound(0, { facts: { durationMs: 1_000, end: 'finished' } })),
      call('c2', inRound(0)),
      call('c3', inRound(1, { facts: { durationMs: 2_000, end: 'error' } })),
      call('c4', inRound(1)),
      message('m', 'Second answer.', inRound(1, { role: 'answer' })),
    ]),
  );
  const [, ...rounds] = (reply!.content[0] as { messages: readonly TranscriptMessage[] }).messages;
  const { turns, slices } = buildTurns(rounds, scope({ ancestors: ['p'] }));
  const steps = rounds.map((round) =>
    groupSteps(messageUnits(round, scope()), { pending: new Set() }).map((step) =>
      step.type === 'group' ? step.units.length : step.unit.part.type,
    ),
  );
  expect(rounds.map(({ id }) => id)).toEqual(['tool:p:transcript', 'tool:p:transcript:round:1']);
  expect([...turns.values()].map(({ durationMs, ended }) => [durationMs, ended])).toEqual([
    [1_000, 'finished'],
    [2_000, 'error'],
  ]);
  expect(new Set(rounds.map(({ id }) => slices.get(id)!.turnKey)).size).toBe(2);
  expect(steps).toEqual([[2], [2, 'text']]);
});
