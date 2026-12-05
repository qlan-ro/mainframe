import type { DisplayContent, DisplayMessage } from '@qlan-ro/mainframe-types';
import { compactOf, segmentActivityOf } from './acp/segment-activity';

function anyBlock(content: readonly DisplayContent[], test: (block: DisplayContent) => boolean): boolean {
  return content.some((block) => {
    if (test(block)) return true;
    if (block.type === 'tool_group' || block.type === 'task_group') return anyBlock(block.calls, test);
    return false;
  });
}

/** Latest assistant row in the active turn, if its reply has started. */
export function liveAssistantId(messages: readonly DisplayMessage[]): string | undefined {
  const latest = messages.findLast(
    (message) =>
      message.type === 'assistant' ||
      (message.type === 'user' &&
        !message.metadata?.queued &&
        (!message.metadata?.pending || message.metadata.sentWhileRunning === false)),
  );
  return latest?.type === 'assistant' ? latest.id : undefined;
}

/** Prose the daemon is still streaming into the turn. */
export function hasStreamingBlock(content: readonly DisplayContent[]): boolean {
  return anyBlock(content, (block) => segmentActivityOf(block)?.streaming === true);
}

/**
 * A turn's actions (Copy, Fork) belong to a settled turn: Copy on one that is still streaming would copy
 * half a sentence. `live` is the turn the chat is still running.
 */
export function isTurnSettled(content: readonly DisplayContent[], live: boolean): boolean {
  return !live && !hasStreamingBlock(content);
}

/**
 * Whether a turn ended cleanly enough to fork from. One cut short is not offered, as on desktop, where an
 * interrupted message is incomplete: a call still in flight or stopped, a turn the daemon reported
 * cancelled (`interrupted`), or one the provider's turn context says was cancelled, failed or invalid.
 */
export function isTurnForkable(content: readonly DisplayContent[], turn: { interrupted?: boolean } = {}): boolean {
  if (turn.interrupted || hasStreamingBlock(content)) return false;
  return !anyBlock(content, (block) => {
    const fields = compactOf(block);
    const status = fields?.status;
    if (status === 'pending' || status === 'in_progress' || status === 'cancelled') return true;
    // The provider's own account of the turn: the Stop of a Claude turn reaches here as `invalid`.
    return fields?.sources?.some((source) => CUT_SHORT.has(source.presentation.state)) === true;
  });
}

const CUT_SHORT: ReadonlySet<string> = new Set(['cancelled', 'failed', 'invalid']);
