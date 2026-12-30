import { useCallback } from 'react';
import { mfToast } from '@/lib/toast';
import { WorkerOffline } from '../../projects/placement/worker-client';
import type { SessionRef } from '../navigation-turn';
import { showAwaySession } from '../new-thread/away-session';
import { useOpenSession } from '../open-session';

/** Opens a session on whichever worker has it. One on an offline worker gets a page that says so, any other failure a toast. */
export function useOpenWorkerSession(): (session: SessionRef) => void {
  const openSession = useOpenSession();
  return useCallback(
    (session) =>
      void openSession(session).catch((error: unknown) => {
        if (error instanceof WorkerOffline) return showAwaySession(session);
        mfToast.error('Couldn’t open the session', { description: error instanceof Error ? error.message : undefined });
      }),
    [openSession],
  );
}
