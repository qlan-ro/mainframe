import { describe, expect, it } from 'vitest';
import type { TranscriptPresentation } from '@qlan-ro/mainframe-types';
import { projectDisplayMessages } from '../project-display';
import { compactOf } from '../segment-activity';
import { FIRST_SEEN, message, thought, toolCall } from './projection-fixtures';

const presentation = (overrides: Partial<TranscriptPresentation> = {}): TranscriptPresentation => ({
  version: 1,
  provider: 'codex',
  turnId: 'turn-1',
  phase: 'work',
  state: 'completed',
  finalEligible: false,
  ...overrides,
});
const textSource = (blockIndex: number, start: number, end: number, context = presentation(), id = `src-${start}`) => ({
  sourceMessageId: id,
  sourceBlockIndex: blockIndex,
  presentation: context,
  target: { type: 'text' as const, contentBlockIndex: blockIndex, startUtf16: start, endUtf16: end },
});
const sources = (...entries: object[]) => ({ presentationSources: { version: 1 as const, sources: entries as never } });
const project = (items: Parameters<typeof projectDisplayMessages>[0]['items']) =>
  projectDisplayMessages({ chatId: 'chat', items, queued: [], firstSeenAt: () => FIRST_SEEN })[0]!.content;

describe('presentation sources on projected blocks', () => {
  it('attaches the provider context to the text block it covers, slice by slice', () => {
    const content = project([
      message(
        'm1',
        'Checking. Done.',
        sources(textSource(0, 0, 10), textSource(0, 10, 15, presentation({ phase: 'final_answer' }))),
      ),
    ]);

    expect(compactOf(content[0]!)?.sources?.map((s) => [s.startUtf16, s.endUtf16, s.presentation.phase])).toEqual([
      [0, 10, 'work'],
      [10, 15, 'final_answer'],
    ]);
  });

  it("leaves a block with no sources, and an older daemon's item, exactly as before", () => {
    expect(compactOf(project([message('m1', 'plain')])[0]!)).toBeUndefined();
  });

  it('refuses a mapping whose slices do not tile the text, rather than guessing which part is work', () => {
    const gap = project([message('m1', 'Checking. Done.', sources(textSource(0, 0, 5), textSource(0, 10, 15)))]);
    const short = project([message('m1', 'Checking. Done.', sources(textSource(0, 0, 5)))]);
    const outOfRange = project([message('m1', 'abc', sources(textSource(0, 0, 99)))]);

    for (const content of [gap, short, outOfRange]) expect(compactOf(content[0]!)?.sources).toBeUndefined();
  });

  it('refuses the whole item when any source points at nothing', () => {
    const content = project([message('m1', 'abc', sources(textSource(0, 0, 3), textSource(4, 0, 1)))]);

    expect(compactOf(content[0]!)?.sources).toBeUndefined();
  });

  it('will not split a surrogate pair', () => {
    const content = project([message('m1', '😀😀', sources(textSource(0, 0, 1), textSource(0, 1, 4)))]);

    expect(compactOf(content[0]!)?.sources).toBeUndefined();
  });

  it("maps a thought's sources onto its one joined thinking leaf", () => {
    const item = thought('t1', 'weighing options', sources(textSource(0, 0, 16)));
    const content = project([item]);

    expect(content[0]).toMatchObject({ type: 'thinking' });
    expect(compactOf(content[0]!)?.sources).toHaveLength(1);
  });

  it("carries a tool call's lifecycle, timing, command metadata and provider context", () => {
    const toolSource = {
      sourceMessageId: 'tool-1',
      sourceBlockIndex: 0,
      presentation: presentation(),
      target: { type: 'block' as const, contentBlockIndex: 0 },
    };
    const content = project([
      toolCall(
        'tool-1',
        { status: 'in_progress' },
        {
          toolCallTiming: { startedAt: 1000 },
          commandExecution: { reportedDurationMs: 5 },
          ...sources(toolSource),
        },
      ),
    ]);

    expect(content[0]).toMatchObject({
      type: 'tool_call',
      timing: { startedAt: 1000 },
      commandExecution: { reportedDurationMs: 5 },
      compact: { status: 'in_progress' },
    });
    expect(compactOf(content[0]!)?.sources?.[0]?.presentation.turnId).toBe('turn-1');
  });

  describe('a turn the user stopped', () => {
    const run = (interrupted: boolean, items: Parameters<typeof projectDisplayMessages>[0]['items']) =>
      projectDisplayMessages({ chatId: 'chat', items, queued: [], firstSeenAt: () => FIRST_SEEN, interrupted });

    it('marks the latest assistant turn', () => {
      const items = [message('m1', 'one', { containerId: 'c1' }), message('m2', 'two', { containerId: 'c2' })];

      expect(run(true, items).map((m) => m.metadata?.interrupted)).toEqual([undefined, true]);
      expect(run(false, items).map((m) => m.metadata?.interrupted)).toEqual([undefined, undefined]);
    });

    it('marks nothing once a later user message began a new turn', () => {
      const items = [message('m1', 'one', { containerId: 'c1' }), message('u', 'again', { containerId: 'c2' }, 'user')];

      expect(run(true, items).every((m) => m.metadata?.interrupted === undefined)).toBe(true);
    });

    it('keeps the container metadata it already had', () => {
      const items = [message('m1', 'one', { containerId: 'c1', messageMeta: { model: 'sonnet' } })];

      expect(run(true, items)[0]!.metadata).toEqual({ model: 'sonnet', interrupted: true });
    });
  });
});
