import { mergeOrderedRecords } from '../../view-model/merge-ordered-records';
import type { TranscriptMessage } from '../../view-model/transcript-message';

export function mergeResumedRecords(
  saved: readonly TranscriptMessage[] = [],
  live: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  return mergeOrderedRecords(saved, live);
}
