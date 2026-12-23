/**
 * Every composer that is mounted, on screen or not, for a worker switch to read before they all go.
 * Each belongs to the worker it was mounted for: after a switch the old ones are still here for a moment.
 */
import { useEffect, useEffectEvent } from 'react';
import type { Attachment } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';

export interface Written {
  text: string;
  attachments: readonly Attachment[];
}
interface OpenComposer {
  workerId: string;
  threadId: string;
  read: () => Written | undefined;
}

const open = new Set<OpenComposer>();

export function useOpenComposer(threadId: string, read: () => Written | undefined): void {
  const current = useEffectEvent(read);
  useEffect(() => {
    const composer = { workerId: getActiveDaemon().id, threadId, read: () => current() };
    open.add(composer);
    return () => {
      open.delete(composer);
    };
  }, [threadId]);
}

/** What each of the active worker's composers holds. */
export function writtenNow(): (Written & { threadId: string })[] {
  const workerId = getActiveDaemon().id;
  return [...open]
    .filter((composer) => composer.workerId === workerId)
    .map(({ threadId, read }) => ({ threadId, ...(read() ?? { text: '', attachments: [] }) }));
}
