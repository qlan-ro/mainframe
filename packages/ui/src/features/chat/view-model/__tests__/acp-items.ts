import { MAINFRAME_META_NAMESPACE, type ContentBlock } from '@qlan-ro/mainframe-types';
import type {
  AccumulatedItem,
  AccumulatedMessageItem,
  AccumulatedThoughtItem,
  AccumulatedToolCallItem,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import { convertAcpItems } from '../convert-acp-item';

type Content = string | ContentBlock[];

export const createdAt = new Date('2026-08-28T00:00:00.000Z');
export const convert = (items: AccumulatedItem[]): TranscriptMessageLike[] => convertAcpItems(items, () => createdAt);

export const meta = (fields: object) => ({ [MAINFRAME_META_NAMESPACE]: fields });
export const text = (value: string) => ({ type: 'text' as const, text: value });
export const image = (data: string, mimeType = 'image/png') => ({ type: 'image' as const, mimeType, data });
const blocks = (content: Content) => (typeof content === 'string' ? [text(content)] : content);

export const message = (
  id: string,
  content: Content,
  fields: object = {},
  extra: Partial<AccumulatedMessageItem> = {},
): AccumulatedMessageItem => ({
  kind: 'message',
  id,
  role: 'agent',
  content: blocks(content),
  meta: meta(fields),
  ...extra,
});

export const thought = (id: string, content: Content, fields: object = {}): AccumulatedThoughtItem => ({
  kind: 'thought',
  id,
  content: blocks(content),
  meta: meta(fields),
});

/** A completed call with no output, unless `extra` says otherwise. */
export const call = (
  id: string,
  fields: object = {},
  extra: Partial<AccumulatedToolCallItem> = {},
): AccumulatedToolCallItem => ({
  kind: 'tool-call',
  id,
  title: 'Bash',
  status: 'completed',
  content: [],
  meta: meta(fields),
  ...extra,
});

/** A text part as an agent message converts to it. */
export const textPart = (itemId: string, value: string) => ({
  ...text(value),
  providerMetadata: { mainframe: { itemId } },
});

/** The part an unadorned `call` converts to. */
export const callPart = (toolCallId: string) => ({
  type: 'tool-call',
  toolCallId,
  toolName: 'Bash',
  args: {},
  result: '',
  providerMetadata: { mainframe: { acpStatus: 'completed' } },
});
