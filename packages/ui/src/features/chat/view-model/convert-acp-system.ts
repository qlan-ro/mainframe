/**
 * A system or error container → its message: the system half (skill, compaction,
 * provider-switch meta) and the styled error block. Split out of
 * `convert-acp-container.ts`; pure.
 */
import type { ContentBlock, TurnItemMeta } from '@qlan-ro/mainframe-types';
import type { ParsedItem } from './convert-acp-container';
import { type ContentPart, ensureNonEmpty } from './content';
import type { MainframeMessageMeta } from './message-meta';
import type { TranscriptMessageLike } from './transcript-message';

function textOf(content: readonly ContentBlock[]): string {
  return content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

export function systemContainer(
  items: readonly ParsedItem[],
  base: { id: string; createdAt: Date },
  turn?: TurnItemMeta,
): TranscriptMessageLike {
  const message = items.find((p) => p.item.kind === 'message');
  const blocks = message && message.item.kind !== 'tool-call' ? message.item.content : [];
  const textParts: ContentPart[] = blocks.flatMap((block) =>
    block.type === 'text' && block.text ? [{ type: 'text', text: block.text } as ContentPart] : [],
  );
  const mf: MainframeMessageMeta = {
    ...(turn && { turn }),
    ...(message?.meta.isCompacted && { isCompacted: true }),
    ...(message?.meta.compaction && { compaction: message.meta.compaction, actionable: false }),
    ...(message?.meta.actionable === false && { actionable: false }),
    ...(message?.meta.skillLoaded && { skillLoaded: message.meta.skillLoaded }),
    ...(message?.meta.providerSwitch && { providerSwitch: message.meta.providerSwitch }),
  };
  return {
    role: 'system',
    content: ensureNonEmpty(textParts),
    ...base,
    ...(Object.keys(mf).length > 0 && { metadata: { custom: { mainframe: mf } } }),
  };
}

export function errorContainer(
  items: readonly ParsedItem[],
  base: { id: string; createdAt: Date },
  turn?: TurnItemMeta,
): TranscriptMessageLike {
  // A container can hold several message segments, so the marker is looked up
  // across all of them rather than on the first — an error container carries
  // no tool calls today and therefore never segments, but nothing here should
  // depend on that staying true.
  const messages = items.filter((p) => p.item.kind === 'message');
  const blocks = messages.flatMap((p) => (p.item.kind === 'message' ? p.item.content : []));
  const fallback = textOf(blocks).trim();
  const errorText =
    messages.find((p) => p.meta.errorText)?.meta.errorText ?? (fallback.length > 0 ? fallback : 'An error occurred');
  // Keep the text part (≥1-content-part invariant + a11y/fallback); the
  // `errorText` meta drives AssistantMessage's styled error block.
  return {
    role: 'assistant',
    content: [{ type: 'text', text: errorText }],
    ...base,
    metadata: { custom: { mainframe: { errorText, ...(turn && { turn }) } satisfies MainframeMessageMeta } },
  };
}
