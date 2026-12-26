/** What "Restart to update" can't bring back, said before it is pressed. The messages themselves come back. */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { waitingDrafts } from '@/features/sessions/new-thread/draft-carry';
import { latest, writtenChats } from '@/features/sessions/new-thread/unsent-in-chat';
import { isCapture } from '../composer/draft-content/compose-message';
import { filesAtRisk } from '../outbox/keep-box';
import { hasDiffComments } from '../tools/bodies/kept-diff-comments';
import { parkedDrafts, type DraftStash } from './draft-stash';

const hasFiles = ({ attachments, rest }: DraftStash) =>
  attachments.length > 0 || rest?.file != null || !!rest?.bound.items.some(isCapture);

/** The boxes no composer of this worker holds: other workers', and new sessions left there. */
const boxesElsewhere = () => [
  ...parkedDrafts().flatMap(([worker, , box]) => (worker === getActiveDaemon().id ? [] : [box])),
  ...waitingDrafts().map(({ message }) => message),
];

export function restartLosses(): string | undefined {
  const files = writtenChats().some((chat) => filesAtRisk(chat, latest(chat).box)) || boxesElsewhere().some(hasFiles);
  const comment = hasDiffComments();
  if (files && comment) return 'Attached files and a diff comment won’t come back';
  if (files) return 'Attached files won’t come back, only their names';
  return comment ? 'An unfinished diff comment won’t come back' : undefined;
}
