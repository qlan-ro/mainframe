import type { IdleArchiveRequest } from '@qlan-ro/mainframe-types';
import type { SessionItem } from './session-custom';
import { sameData } from './same-data';
import { sessionStatus } from './session-status';

export const CANNOT_CHECK_IDLE =
  'This worker can’t check that the session is still idle. Update Mainframe on it, then try again.';

/** Archiving would stop or drop something of this session, its side chat or an agent it started. */
export function archiveStopsWork({ custom }: SessionItem): boolean {
  const unanswered = !!custom.decisionWaiting || !!custom.agentOutbox?.length;
  return !!custom.isRunning || unanswered || sessionStatus(custom) !== 'idle';
}

/** The side chat as the person saw it. A later read could hide what happened to it since. */
export function sideChatAsSeen({ custom }: SessionItem): IdleArchiveRequest['sideChat'] {
  if (!custom.sideChatId) return null;
  if (!custom.sideChatUpdatedAt) throw new Error(CANNOT_CHECK_IDLE);
  return { id: custom.sideChatId, updatedAt: custom.sideChatUpdatedAt };
}

/** Nothing happened to the session since the person chose to archive it. */
export function sessionUnchanged(original: SessionItem, current: SessionItem): boolean {
  return (
    current.status === original.status && current.title === original.title && sameData(original.custom, current.custom)
  );
}
