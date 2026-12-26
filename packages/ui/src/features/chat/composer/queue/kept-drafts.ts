/**
 * What a queued message was written as, quotes, notes and files included, for as long as this window runs.
 * One taken back unchanged returns as it was; its sent text alone would flatten them.
 */
import type { SubmittedDraft } from '../unsent/unsent-store';

const kept = new Map<string, { content: string; draft: SubmittedDraft }>();

export function keepDraft(messageId: string, content: string, draft: SubmittedDraft | undefined): void {
  if (draft) kept.set(messageId, { content, draft });
}

/** The draft of `messageId`, once, unless the message was edited since. */
export function takeKeptDraft(messageId: string, content: string): SubmittedDraft | undefined {
  const found = kept.get(messageId);
  kept.delete(messageId);
  return found?.content === content ? found.draft : undefined;
}
