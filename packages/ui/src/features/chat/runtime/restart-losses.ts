import { isCapture } from '../composer/draft-content/compose-message';
import { filesAtRisk } from '../outbox/keep-box';
import { restartBoxes, restartProblem } from './restart-drafts';
import type { DraftStash } from './draft-stash';

const hasFiles = ({ attachments, rest }: DraftStash) =>
  attachments.length > 0 || rest?.file != null || !!rest?.bound.items.some(isCapture);

export function restartLosses(): string | undefined {
  const entries = restartBoxes();
  const files = entries.some(({ open, chat, draft }) => (open ? filesAtRisk(chat, draft) : hasFiles(draft)));
  const reason = restartProblem(entries);
  return [reason, files && 'Attached files won’t come back, only their names'].filter(Boolean).join(' ') || undefined;
}
