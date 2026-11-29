import type { TranscriptMessage } from '../../view-model/transcript-message';

export function mergeResumedRecords(
  saved: readonly TranscriptMessage[] = [],
  live: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  const seen = new Set(saved.map(({ id }) => id));
  const added = live.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return added.length ? [...saved, ...added] : saved;
}
