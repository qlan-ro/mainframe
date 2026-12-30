'use client';

import { useRef, type ReactNode } from 'react';
import { watchPlace } from '@/features/sessions/new-thread/draft-place';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import { isSharedConversation, useDirectory, directBot } from '@/features/projects/bot-listings';
import { useActiveThreadId } from '../runtime/use-active-thread-id';
import { useFileReferences } from './file-reference-store';
import { FileReferenceRefused, readFileReference } from './read-file-reference';

/**
 * "Reference a Mac file…": on another worker, the person picks one text file for their next message.
 * This Mac's own sessions read files directly, and a shared bot's conversation never gets one.
 */
export function useFileReferencePicker(): { eligible: boolean; open: () => void; input: ReactNode } {
  const threadId = useActiveThreadId();
  const ref = useRef<HTMLInputElement>(null);
  const shared = useDirectory((s) => directBot(s.entries, threadId)?.shared === true);
  const eligible = !!threadId && getActiveDaemon().kind === 'remote' && !shared;

  async function choose(file: File | undefined) {
    if (!file || !threadId) return;
    const workerId = getActiveDaemon().id;
    const current = watchPlace(threadId);
    try {
      const reference = await readFileReference(file);
      if (!current() || isSharedConversation(threadId)) return;
      useFileReferences.getState().choose(threadId, { reference, workerId });
    } catch (error) {
      const description = error instanceof FileReferenceRefused ? error.message : 'Couldn’t read the file.';
      mfToast.error('File not referenced', { description });
    }
  }

  const input = (
    <input
      ref={ref}
      type="file"
      hidden
      aria-hidden
      tabIndex={-1}
      data-testid="composer-file-reference-input"
      onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        void choose(file);
      }}
    />
  );
  return { eligible, open: () => ref.current?.click(), input };
}
