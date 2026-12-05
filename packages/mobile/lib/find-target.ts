import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';
import { segmentActivityOf } from './acp/segment-activity';

/**
 * Whether the block shows the transcript item `itemId`: prose by its segment, a tool call by its own id, and a
 * subagent card or tool group when any item inside it does. Blocks with no item of their own (images,
 * errors) never match.
 */
export function blockHoldsItem(block: DisplayContent, itemId: string): boolean {
  switch (block.type) {
    case 'text':
    case 'thinking':
      return segmentActivityOf(block)?.itemId === itemId;
    case 'tool_call':
      return block.id === itemId;
    case 'tool_group':
      return block.calls.some((call) => blockHoldsItem(call, itemId));
    case 'task_group':
      return block.agentId === itemId || block.calls.some((call) => blockHoldsItem(call, itemId));
    default:
      return false;
  }
}

/** Index of the first top-level block of the message that shows the item, or -1. */
export function blockIndexOfItem(message: Pick<DisplayMessage, 'content'>, itemId: string): number {
  return message.content.findIndex((block) => blockHoldsItem(block, itemId));
}

export interface LocateGeometry {
  /** Top of the message row and of the target block inside it, measured against the scroll content. */
  rowY: number;
  rowHeight: number;
  targetY: number;
  targetHeight: number;
  /** Height of the list's viewport and of its whole content; 0 while not yet known. */
  viewport: number;
  content: number;
}

/**
 * The scroll offset that centres a block inside a tall row of the inverted list. Centring the row itself
 * would land half a turn away from a block in a turn of hundreds of items. An inverted list flips every row
 * around its own centre, so the block sits as far above the row's end as it measures below the row's start.
 * The result is clamped to the scrollable range, because a native scroll to an offset outside it is ignored.
 */
export function centerOffset(g: LocateGeometry): number {
  const inRow = g.targetY - g.rowY;
  const center = g.rowY + g.rowHeight - inRow - g.targetHeight / 2;
  const max = g.content > 0 ? Math.max(0, g.content - g.viewport) : Number.POSITIVE_INFINITY;
  return Math.min(max, Math.max(0, center - g.viewport / 2));
}
