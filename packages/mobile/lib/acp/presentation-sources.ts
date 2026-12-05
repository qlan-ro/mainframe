/**
 * Maps the daemon's `ItemMeta.presentationSources` onto the leaves one item projects to. A source names
 * a slice of a text block (or a whole image/tool block) and the provider-reported turn context it belongs
 * to: turn id, phase (work, commentary or final answer), lifecycle state and timing. The mapping is
 * all-or-nothing per item: a source that points at nothing, or text slices that do not tile their block, leave
 * the item unmapped, and an unmapped item is shown as ordinary visible content rather than guessed at.
 */
import type { ItemMeta, PresentationSource, TranscriptPresentation } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from './accumulated-item';

export interface NativePartSource {
  readonly sourceMessageId: string;
  readonly sourceBlockIndex: number;
  readonly presentation: TranscriptPresentation;
  readonly streaming?: boolean;
  /** UTF-16 range of the text this source covers, within the leaf's text. Absent for a block source. */
  readonly startUtf16?: number;
  readonly endUtf16?: number;
}
/** Leaf ordinal within the item (a message's block index; 0 for a thought or tool call) -> its sources. */
export type ItemSources = ReadonlyMap<number, readonly NativePartSource[]>;
type Target = { ordinal: number; source: NativePartSource; text?: string };

function boundary(text: string, offset: number): boolean {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length) return false;
  const before = text.charCodeAt(offset - 1);
  const after = text.charCodeAt(offset);
  return !(before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff);
}

function targetOf(item: AccumulatedItem, source: PresentationSource): Target | undefined {
  const { target: location, ...identity } = source;
  if (item.kind === 'tool-call') {
    return location.type === 'block' && location.contentBlockIndex === 0 ? { ordinal: 0, source: identity } : undefined;
  }
  const block = item.content[location.contentBlockIndex];
  if (!block) return undefined;
  if (location.type === 'block') {
    return item.kind === 'message' && block.type === 'image'
      ? { ordinal: location.contentBlockIndex, source: identity }
      : undefined;
  }
  if (
    block.type !== 'text' ||
    !boundary(block.text, location.startUtf16) ||
    !boundary(block.text, location.endUtf16) ||
    location.endUtf16 <= location.startUtf16
  )
    return undefined;
  // A thought's text blocks are one leaf: offsets count from the start of the joined text.
  const thought = item.kind === 'thought';
  const prefix = thought
    ? item.content
        .slice(0, location.contentBlockIndex)
        .reduce((sum, part) => sum + (part.type === 'text' ? part.text.length : 0), 0)
    : 0;
  return {
    ordinal: thought ? 0 : location.contentBlockIndex,
    text: thought ? item.content.map((part) => (part.type === 'text' ? part.text : '')).join('') : block.text,
    source: { ...identity, startUtf16: prefix + location.startUtf16, endUtf16: prefix + location.endUtf16 },
  };
}

function covered(targets: Target[]): boolean {
  if (targets[0]?.text === undefined) return targets.length === 1;
  const identities = new Set<string>();
  let end = 0;
  for (const { source } of targets) {
    const identity = JSON.stringify([source.sourceMessageId, source.sourceBlockIndex]);
    if (source.startUtf16 !== end || identities.has(identity) || !boundary(targets[0].text, source.endUtf16!))
      return false;
    identities.add(identity);
    end = source.endUtf16!;
  }
  return end === targets[0].text.length;
}

export function mapItemSources(item: AccumulatedItem, meta: ItemMeta): ItemSources {
  const entries = meta.presentationSources?.sources ?? [];
  const result = new Map<number, NativePartSource[]>();
  if (!entries.length) return result;
  const mapped = entries.map((entry) => targetOf(item, entry));
  if (mapped.some((entry) => !entry)) return result;
  const buckets = new Map<number, Target[]>();
  for (const entry of mapped as Target[]) {
    const bucket = buckets.get(entry.ordinal) ?? [];
    bucket.push(entry);
    buckets.set(entry.ordinal, bucket);
  }
  for (const [ordinal, targets] of buckets) {
    targets.sort((a, b) => (a.source.startUtf16 ?? 0) - (b.source.startUtf16 ?? 0));
    if (covered(targets))
      result.set(
        ordinal,
        targets.map(({ source }) => source),
      );
  }
  return result;
}

export function sourceIdentity(source: NativePartSource): string {
  return JSON.stringify([
    source.presentation.provider,
    source.presentation.turnId,
    source.presentation.parentToolUseId,
    source.sourceMessageId,
    source.sourceBlockIndex,
  ]);
}
