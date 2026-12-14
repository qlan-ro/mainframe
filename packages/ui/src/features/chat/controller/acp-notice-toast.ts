/**
 * A session's `notice` updates, shown as toasts. Several controllers can watch one session and
 * each receives the same frame, so a frame shows once.
 */
import type { SessionUpdate } from '@qlan-ro/mainframe-types';
import { mfToast } from '@/lib/toast';

export type NoticeUpdate = Extract<SessionUpdate, { sessionUpdate: 'notice' }>;

const shown = new WeakSet<NoticeUpdate>();

export function showNotice(notice: NoticeUpdate): void {
  if (shown.has(notice)) return;
  shown.add(notice);
  toastFor(notice.severity)(notice.title, notice.description ? { description: notice.description } : undefined);
}

function toastFor(severity: NoticeUpdate['severity']) {
  if (severity === 'warning') return mfToast.warning;
  if (severity === 'error') return mfToast.error;
  return mfToast.info;
}
