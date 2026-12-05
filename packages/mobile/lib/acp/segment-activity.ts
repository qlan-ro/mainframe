import type { DisplayContent, ToolCallStatus } from '@qlan-ro/mainframe-types';
import type { AccumulatedItem } from './accumulated-item';
import type { NativePartSource } from './presentation-sources';

export interface SegmentActivity {
  itemId: string;
  key: string;
  origin: 'live' | 'replay';
  streaming: boolean;
}

/** What the Compact transcript reads off a block that the shared `DisplayContent` shape has no field for. */
export interface CompactFields {
  /** A tool call's or subagent's ACP lifecycle status. */
  status?: ToolCallStatus;
  /** The provider turn context of the block, or of each slice of its text; absent from an older daemon. */
  sources?: readonly NativePartSource[];
}

export type MobileDisplayContent = DisplayContent & { segment?: SegmentActivity; compact?: CompactFields };

export function compactOf(content: DisplayContent): CompactFields | undefined {
  return (content as MobileDisplayContent).compact;
}

export function segmentFor(item: AccumulatedItem, blockOrdinal: number, streaming: boolean): SegmentActivity {
  return { itemId: item.id, key: JSON.stringify([item.id, blockOrdinal]), origin: item.origin, streaming };
}

export function segmentActivityOf(content: DisplayContent): SegmentActivity | undefined {
  return (content as MobileDisplayContent).segment;
}

function identityKey(content: DisplayContent): string | undefined {
  switch (content.type) {
    case 'tool_call':
      return `tool:${content.id}`;
    case 'task_group':
      return `task:${content.agentId}`;
    case 'tool_group': {
      const first = content.calls[0];
      return first ? `group:${identityKey(first) ?? ''}` : undefined;
    }
    case 'image':
      return `image:${content.mediaType}:${content.data.length}:${content.data.slice(0, 24)}`;
    default:
      return undefined;
  }
}

/**
 * React keys for a turn's blocks, stable when a page of earlier items is
 * loaded into the turn: a block keeps its key (and so its mounted card and
 * expanded state) whatever its index becomes. Blocks with no identity of their
 * own fall back to their index.
 */
export function contentKeys(blocks: readonly DisplayContent[]): Array<string | number> {
  const seen = new Map<string, number>();
  return blocks.map((block, index) => {
    const base = segmentActivityOf(block)?.key ?? identityKey(block);
    if (base === undefined) return index;
    const repeat = seen.get(base) ?? 0;
    seen.set(base, repeat + 1);
    return repeat === 0 ? base : `${base}#${repeat}`;
  });
}
