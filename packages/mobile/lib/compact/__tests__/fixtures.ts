/**
 * Builders for the Compact model suites. Not a `*.test.ts`, so vitest never collects it as a suite.
 */
import type { DisplayContent, DisplayMessage, ToolCallStatus, TranscriptPresentation } from '@qlan-ro/mainframe-types';
import type { NativePartSource } from '../../acp/presentation-sources';
import type { CompactPart, CompactToolPart, KeyedPart } from '../types';
import type { TurnScope } from '../turn-types';

export const scope: TurnScope = { rootThreadId: 'chat', ancestors: [], pendingToolIds: new Set<string>() };

export function context(overrides: Partial<TranscriptPresentation> = {}): TranscriptPresentation {
  return {
    version: 1,
    provider: 'codex',
    turnId: 'turn-1',
    phase: 'work',
    state: 'completed',
    finalEligible: false,
    ...overrides,
  };
}

export function source(
  id: string,
  presentation: Partial<TranscriptPresentation> = {},
  range?: [number, number],
): NativePartSource {
  return {
    sourceMessageId: id,
    sourceBlockIndex: 0,
    presentation: context(presentation),
    ...(range && { startUtf16: range[0], endUtf16: range[1] }),
  };
}

/** A text block whose provider context says what part of the turn it is. */
export function text(
  value: string,
  sources?: NativePartSource[],
  segment = { itemId: `item-${value}`, key: JSON.stringify([`item-${value}`, 0]) },
): DisplayContent {
  return {
    type: 'text',
    text: value,
    segment: { ...segment, origin: 'live', streaming: false },
    ...(sources && { compact: { sources } }),
  } as DisplayContent;
}

export function final(value: string, presentation: Partial<TranscriptPresentation> = {}, id = 'final'): DisplayContent {
  return text(value, [source(id, { phase: 'final_answer', finalEligible: true, ...presentation })], {
    itemId: id,
    key: JSON.stringify([id, 0]),
  });
}

export function call(
  id: string,
  name: string,
  input: Record<string, unknown> = {},
  status: ToolCallStatus | undefined = 'completed',
  extra: Partial<Extract<DisplayContent, { type: 'tool_call' }>> & { sources?: NativePartSource[] } = {},
): DisplayContent {
  const { sources, ...rest } = extra;
  return {
    type: 'tool_call',
    id,
    name,
    input,
    category: 'default',
    result: status === 'completed' || status === 'failed' ? { content: '', isError: status === 'failed' } : undefined,
    compact: { ...(status && { status }), ...(sources && { sources }) },
    ...rest,
  } as DisplayContent;
}

/** A completed call that belongs to a provider turn's work. */
export function work(id: string, name: string, input: Record<string, unknown> = {}, turnId = 'turn-1'): DisplayContent {
  return call(id, name, input, 'completed', { sources: [source(id, { turnId })] });
}

export function message(
  id: string,
  content: DisplayContent[],
  type: DisplayMessage['type'] = 'assistant',
): DisplayMessage {
  return { id, chatId: 'chat', type, content, timestamp: '2026-10-01T00:00:00.000Z' };
}

export const user = (id: string): DisplayMessage => message(id, [{ type: 'text', text: id }], 'user');

/** A plain tool part for the row builders. */
export function tool(overrides: Partial<CompactToolPart> = {}): CompactToolPart {
  return {
    type: 'tool-call',
    toolCallId: 'call',
    toolName: 'Read',
    args: { file_path: 'src/file.ts' },
    status: 'completed',
    result: { content: '', isError: false },
    live: false,
    ...overrides,
  };
}

export function keyed(key: string, overrides: Partial<CompactToolPart> = {}): KeyedPart {
  return { key, part: tool({ toolCallId: `call-${key}`, ...overrides }) };
}

export const prose = (key: string, textValue = 'Explanation'): KeyedPart => ({
  key,
  part: { type: 'text', text: textValue, running: false } as CompactPart,
});
