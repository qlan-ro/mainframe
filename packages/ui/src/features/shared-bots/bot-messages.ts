import type { TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';
import type {
  TranscriptMessage,
  TranscriptPart,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';

type Row = BotSession['rows'][number];
export type BotRun = Pick<BotSession, 'id' | 'running' | 'rows'>;

/** The worker sends no times, and the transcript shows none for a message without one. */
const UNDATED = undefined as unknown as Date;

/** A tool row names its tool and nothing else. */
function partOf(row: Row, id: string): TranscriptPart {
  if (row.role !== 'tool') return { type: 'text', text: row.text };
  return {
    type: 'tool-call',
    toolCallId: id,
    toolName: row.text,
    args: {},
    argsText: '{}',
    ...(row.complete && { result: '' }),
    providerMetadata: { mainframe: { acpStatus: row.complete ? 'completed' : 'in_progress' } },
  };
}

/** Each row's place in its turn, by the daemon's rule: a turn's last run of prose is its answer. */
function turnsOf(session: string, rows: readonly Row[]): TurnItemMeta[] {
  let id = `turn:${session}`;
  return rows.map((row, index) => {
    if (row.role === 'user') id = `turn:${session}:${row.id}`;
    const rest = rows.slice(index);
    const next = rest.findIndex(({ role }, i) => i > 0 && role === 'user');
    const worksOn = rest.slice(0, next < 0 ? undefined : next).some(({ role }) => role === 'tool');
    if (row.role === 'user') return { id, part: 0, role: 'prompt', ...(row.stopped && { facts: { end: 'stopped' } }) };
    return { id, part: 0, role: worksOn ? 'work' : 'answer' };
  });
}

/** Whether the last run was stopped before it used a tool. The transcript marks a stop on the steps, and here are none. */
export function stoppedWithoutSteps({ running, rows }: BotRun): boolean {
  const asked = rows.map(({ role }) => role).lastIndexOf('user');
  return !running && rows[asked]?.stopped === true && !rows.slice(asked).some(({ role }) => role === 'tool');
}

/** A shared bot's conversation as the app's transcript reads one. */
export function botMessages({ id: session, rows }: BotRun): TranscriptMessage[] {
  const turns = turnsOf(session, rows);
  return rows.map((row, index) => {
    const id = `${session}:${row.id}`;
    const turn = turns[index]!;
    const mainframe: MainframeMessageMeta = { turn, partTurns: [turn] };
    const message = { id, createdAt: UNDATED, content: [partOf(row, id)], metadata: { custom: { mainframe } } };
    if (row.role === 'user') return { ...message, role: 'user', attachments: [] };
    const status = row.complete ? ({ type: 'complete', reason: 'stop' } as const) : ({ type: 'running' } as const);
    return { ...message, role: 'assistant', status };
  });
}
