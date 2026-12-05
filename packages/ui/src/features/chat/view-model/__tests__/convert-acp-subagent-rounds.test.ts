/**
 * A Codex card reopened inside one parent turn (`sendInput`, `resumeAgent`) with no prompt between its rounds
 * (todo #467): its steps keep the parent turn's `id`, and the daemon's `round` tells the rounds apart.
 */
import { describe, expect, it } from 'vitest';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { normalizeMessages } from '../aui-bridge';
import { convertAcpItems } from '../convert-acp-item';
import type { TranscriptMessage } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { buildTurns } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { groupSteps } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/group-steps';
import { messageUnits } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-units';
import { scope } from '../../../../../../client-core/tests/transcript/view-model/turn/__tests__/fixtures';

const meta = (fields: Record<string, unknown>) => ({ '_mainframe.dev': fields });
const turn = (role: TurnItemMeta['role'], more: Partial<TurnItemMeta> = {}): TurnItemMeta => ({
  id: 'turn:u1',
  part: 0,
  role,
  ...more,
});
const step = (id: string, stamp: TurnItemMeta): AccumulatedItem => ({
  kind: 'tool-call',
  id: `tool:${id}`,
  title: 'Bash',
  status: 'completed',
  rawInput: { command: id },
  content: [],
  meta: meta({ containerId: 'p', parentToolCallId: 'tool:p', sourceToolCallId: id, turn: stamp }),
});
const prose = (id: string, text: string, stamp: TurnItemMeta): AccumulatedItem => ({
  kind: 'message',
  id,
  role: 'agent',
  content: [{ type: 'text', text }],
  meta: meta({ containerId: 'p', parentToolCallId: 'tool:p', turn: stamp }),
});

/** The card's steps as the daemon stamps two promptless rounds: each round's first item carries its facts. */
function steps(): readonly TranscriptMessage[] {
  const items: AccumulatedItem[] = [
    {
      kind: 'tool-call',
      id: 'tool:p',
      title: 'CollabAgent',
      status: 'completed',
      rawInput: { prompt: 'look' },
      content: [],
      meta: meta({ containerId: 'a1', subagent: true, sourceToolCallId: 'p', turn: turn('work', { child: 'agent' }) }),
    },
    step('c1', turn('work', { round: 0, facts: { durationMs: 1_000, end: 'finished' } })),
    step('c2', turn('work', { round: 0 })),
    step('c3', turn('work', { round: 1, facts: { durationMs: 2_000, end: 'error' } })),
    step('c4', turn('work', { round: 1 })),
    prose('m', 'Second answer.', turn('answer', { round: 1 })),
  ];
  const [message] = normalizeMessages(convertAcpItems(items, () => new Date(0)));
  const card = message!.content[0]!;
  if (card.type !== 'tool-call' || !card.messages) throw new Error('no card steps');
  return card.messages as readonly TranscriptMessage[];
}

describe('a Codex card’s promptless rounds', () => {
  it('draws each round as a turn of its own, with its own facts', () => {
    const messages = steps().filter((message) => message.role === 'assistant');
    expect(messages.map((message) => message.id)).toEqual(['tool:p:transcript', 'tool:p:transcript:round:1']);
    const model = buildTurns(messages, scope({ ancestors: ['p'] }));
    const turns = [...model.turns.values()];
    expect(turns.map((built) => [built.durationMs, built.ended])).toEqual([
      [1_000, 'finished'],
      [2_000, 'error'],
    ]);
    const keys = messages.map((message) => model.slices.get(message.id)!.turnKey);
    expect(new Set(keys).size).toBe(2);
  });

  it('never groups one round’s calls with the next round’s', () => {
    const groups = steps()
      .filter((message) => message.role === 'assistant')
      .map((message) =>
        groupSteps(messageUnits(message, scope()), { pending: new Set() }).map((built) =>
          built.type === 'group' ? built.units.length : built.unit.part.type,
        ),
      );
    expect(groups).toEqual([[2], [2, 'text']]);
  });
});
