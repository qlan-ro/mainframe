/**
 * Every composer that is mounted, on screen or not, for a worker switch to read before they all go.
 * Each belongs to the worker it was mounted for: after a switch the old ones are still here for a moment.
 */
import { useEffect, useEffectEvent } from 'react';
import type { Attachment } from '@assistant-ui/react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { takeStashedText } from '../../runtime/draft-stash';

export interface Written {
  text: string;
  attachments: readonly Attachment[];
}
interface OpenComposer {
  workerId: string;
  threadId: string;
  read: () => Written | undefined;
  clearText: () => void;
}

const open = new Set<OpenComposer>();

export function useOpenComposer(threadId: string, read: () => Written | undefined, clearText: () => void): void {
  const current = useEffectEvent(read);
  const clear = useEffectEvent(clearText);
  useEffect(() => {
    const composer = { workerId: getActiveDaemon().id, threadId, read: () => current(), clearText: () => clear() };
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

/**
 * Takes the text a chat's composer holds, on screen or closed, for a quote added from another chat to stand under it.
 */
export function takeText(threadId: string): string {
  const workerId = getActiveDaemon().id;
  const written = [...open].filter((composer) => composer.workerId === workerId && composer.threadId === threadId);
  const texts = written.map(({ read }) => read()?.text ?? '');
  for (const composer of written) composer.clearText();
  return [takeStashedText(threadId), ...texts].filter(Boolean).join('\n\n');
}
