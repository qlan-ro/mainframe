import type { SessionItem } from './session-custom';
import { sameData } from './same-data';
import { sessionStatus } from './session-status';

/** Archiving would stop something: this session, its side chat or an agent it started. */
export function archiveStopsWork({ custom }: SessionItem): boolean {
  return !!custom.isRunning || sessionStatus(custom) !== 'idle';
}

/** Nothing happened to the session since the person chose to archive it. */
export function sessionUnchanged(original: SessionItem, current: SessionItem): boolean {
  return (
    current.status === original.status && current.title === original.title && sameData(original.custom, current.custom)
  );
}
