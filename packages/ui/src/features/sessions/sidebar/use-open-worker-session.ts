import { useCallback } from 'react';
import { mfToast } from '@/lib/toast';
import type { SessionRef } from '../navigation-turn';
import { useOpenSession } from '../open-session';

/** Opens a session on whichever worker has it, and says so when that fails. */
export function useOpenWorkerSession(): (session: SessionRef) => void {
  const openSession = useOpenSession();
  return useCallback(
    (session) =>
      void openSession(session).catch((error: unknown) =>
        mfToast.error('Couldn’t open session', { description: error instanceof Error ? error.message : undefined }),
      ),
    [openSession],
  );
}
