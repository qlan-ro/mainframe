/** The daemon's turn stamps (todo #467) ride each converted message and part. */
import { describe, expect, it } from 'vitest';
import type { TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import { normalizeMessage } from '../aui-bridge';
import { convertAcpItems } from '../convert-acp-item';
import type { MainframeMessageMeta } from '@qlan-ro/mainframe-client-core/transcript/view-model/message-meta';

const stampFor = () => new Date('2026-11-30T00:00:00.000Z');
const meta = (fields: Record<string, unknown>) => ({ '_mainframe.dev': fields });
const turn = (role: TurnItemMeta['role'], more: Partial<TurnItemMeta> = {}): TurnItemMeta => ({
  id: 'turn:u1',
  part: 0,
  role,
  ...more,
});
const mainframe = (message: TranscriptMessageLike) =>
  (message.metadata?.custom as { mainframe?: MainframeMessageMeta } | undefined)?.mainframe;

describe('turn stamps on converted messages', () => {
  it('gives each part of an assistant message its own item’s stamp, and the message its first', () => {
    const facts = { durationMs: 900 };
    const items: AccumulatedItem[] = [
      {
        kind: 'thought',
        id: 'th',
        content: [{ type: 'text', text: 'Hmm' }],
        meta: meta({ containerId: 'c1', turn: turn('work', { facts }) }),
      },
      {
        kind: 'tool-call',
        id: 'call',
        title: 'Bash',
        status: 'failed',
        content: [],
        meta: meta({ containerId: 'c1', turn: turn('work', { outcome: 'failed' }) }),
      },
      {
        kind: 'message',
        id: 'm',
        role: 'agent',
        content: [
          { type: 'text', text: 'One' },
          { type: 'text', text: 'Two' },
        ],
        meta: meta({ containerId: 'c1', turn: turn('answer') }),
      },
    ];
    const [message] = convertAcpItems(items, stampFor);
    expect(mainframe(message!)?.turn).toEqual(turn('work', { facts }));
    expect(mainframe(message!)?.partTurns).toEqual([
      turn('work', { facts }),
      turn('work', { outcome: 'failed' }),
      turn('answer'),
      turn('answer'),
    ]);
  });

  it('stamps a prompt, a system message and an error with their first item’s stamp', () => {
    const prompt = turn('prompt', { facts: { end: 'finished' } });
    const skill = turn('marker', { absorbedBy: ['skill-call'] });
    const items: AccumulatedItem[] = [
      {
        kind: 'message',
        id: 'u1',
        role: 'user',
        content: [{ type: 'text', text: 'Go' }],
        meta: meta({ turn: prompt }),
      },
      {
        kind: 'message',
        id: 's1',
        role: 'agent',
        content: [{ type: 'text', text: '# Skill' }],
        meta: meta({ kind: 'system', turn: skill }),
      },
      {
        kind: 'message',
        id: 'e1',
        role: 'agent',
        content: [{ type: 'text', text: 'Boom' }],
        meta: meta({ kind: 'error', errorText: 'Boom', turn: turn('work') }),
      },
    ];
    expect(convertAcpItems(items, stampFor).map((message) => mainframe(message)?.turn)).toEqual([
      prompt,
      skill,
      turn('work'),
    ]);
  });

  it('keeps each part’s stamp in place when a blank part is dropped', () => {
    const items: AccumulatedItem[] = [
      {
        kind: 'thought',
        id: 'th',
        content: [{ type: 'text', text: ' ' }],
        meta: meta({ containerId: 'c1', turn: turn('work') }),
      },
      {
        kind: 'message',
        id: 'm',
        role: 'agent',
        content: [{ type: 'text', text: 'Done' }],
        meta: meta({ containerId: 'c1', turn: turn('answer') }),
      },
    ];
    const normalized = normalizeMessage(convertAcpItems(items, stampFor)[0]!);
    expect(normalized.content.map((part) => part.type)).toEqual(['text']);
    expect(mainframe(normalized as TranscriptMessageLike)?.partTurns).toEqual([turn('answer')]);
  });
});
