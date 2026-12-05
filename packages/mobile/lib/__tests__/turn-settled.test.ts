import { describe, expect, it } from 'vitest';
import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';
import type { MobileDisplayContent } from '../acp/segment-activity';
import { isTurnForkable, isTurnSettled, liveAssistantId } from '../turn-settled';

const segment = (streaming: boolean) => ({ itemId: 'i', key: 'k', origin: 'live' as const, streaming });
const text = (streaming: boolean): MobileDisplayContent => ({ type: 'text', text: 'hi', segment: segment(streaming) });
const tool = (status?: string): MobileDisplayContent =>
  ({
    type: 'tool_call',
    id: 't',
    name: 'Bash',
    input: {},
    category: 'default',
    compact: { status },
  }) as MobileDisplayContent;

describe('isTurnSettled', () => {
  it('waits while the chat still runs the turn or its prose is still streaming', () => {
    expect(isTurnSettled([text(false)], true)).toBe(false);
    expect(isTurnSettled([text(true)], false)).toBe(false);
    expect(isTurnSettled([text(false)], false)).toBe(true);
  });

  it('sees streaming prose inside a subagent or a tool group', () => {
    const nested = { type: 'task_group', agentId: 'a', taskArgs: {}, calls: [text(true)] } as DisplayContent;
    expect(isTurnSettled([nested], false)).toBe(false);
  });
});

describe('isTurnForkable', () => {
  it('refuses a turn with a call still in flight or stopped, and one still streaming', () => {
    expect(isTurnForkable([tool('in_progress')])).toBe(false);
    expect(isTurnForkable([tool('pending')])).toBe(false);
    expect(isTurnForkable([tool('cancelled')])).toBe(false);
    expect(isTurnForkable([text(true)])).toBe(false);
  });

  it('accepts a completed turn, including one whose call failed', () => {
    expect(isTurnForkable([text(false), tool('completed'), tool('failed')])).toBe(true);
    expect(isTurnForkable([tool(undefined)])).toBe(true);
  });

  it('refuses a turn the daemon reported cancelled, and one whose provider context says it was cut short', () => {
    expect(isTurnForkable([text(false)], { interrupted: true })).toBe(false);
    for (const state of ['cancelled', 'failed', 'invalid']) {
      const cut = {
        type: 'tool_call',
        id: 't',
        name: 'Bash',
        input: {},
        category: 'default',
        compact: { status: 'failed', sources: [{ presentation: { state } }] },
      };
      expect(isTurnForkable([cut as never])).toBe(false);
    }
    const fine = {
      type: 'tool_call',
      id: 't',
      name: 'Bash',
      input: {},
      category: 'default',
      compact: { status: 'completed', sources: [{ presentation: { state: 'completed' } }] },
    };
    expect(isTurnForkable([fine as never])).toBe(true);
  });
});

it.each([{ queued: true }, { pending: true, sentWhileRunning: true }])(
  'keeps the active assistant before a provisional prompt (%j)',
  (metadata) => {
    const assistant: DisplayMessage = { id: 'a', chatId: 'chat', content: [], timestamp: 'T', type: 'assistant' };
    const prompt: DisplayMessage = { ...assistant, id: 'u', type: 'user', metadata };

    expect(liveAssistantId([assistant, prompt])).toBe(assistant.id);
    expect(liveAssistantId([assistant, { ...prompt, metadata: undefined }])).toBeUndefined();
  },
);
