import { mergeOrderedRecords } from '../../view-model/merge-ordered-records';
import type { TranscriptMessage } from '../../view-model/transcript-message';

export function mergeResumedRecords(
  saved: readonly TranscriptMessage[] = [],
  live: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  return mergeOrderedRecords(saved, live);
}

/**
 * A running card's saved pages with every step its row drew live (todo #467),
 * merged by message id: `streamed` holds each step's latest live copy in the
 * order the steps arrived, so a step that has since left the row's last steps
 * neither goes back to an older saved copy nor goes missing when no page holds
 * it yet. A message both hold takes the live copy unless it is the cut-down copy
 * of the row's last steps (fewer parts than the page holds).
 */
export function mergeLivePreview(
  saved: readonly TranscriptMessage[],
  streamed: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  const fresh = new Map(streamed.map((message) => [message.id, message]));
  let changed = false;
  const current = saved.map((message) => {
    const live = fresh.get(message.id);
    if (!live || live === message || live.content.length < message.content.length) return message;
    changed = true;
    return live;
  });
  return mergeOrderedRecords(changed ? current : saved, streamed);
}
