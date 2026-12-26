/**
 * useWorktreeSession — creates a new daemon chat scoped to a worktree and
 * switches the sessions runtime to it.
 *
 * The caller resolves `adapterId` from the active thread's `custom.adapterId`
 * (via activeSessionCustom) with `'claude'` as the fallback: it picks the ACP
 * connection the session is created on. Passed as an arg rather than read here
 * so the hook remains runtime-provider-free (simpler to test).
 */
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import { createAcpSession } from '@/lib/daemon/acp-sessions';

export function useWorktreeSession(port: number, projectId: string | undefined, adapterId: string) {
  const aui = useAui();
  return useCallback(
    async (path: string, branchName: string): Promise<void> => {
      if (!projectId) return;
      const chat = await createAcpSession(port, adapterId, { projectId, worktree: { path, branchName } });
      await aui.threads.reload();
      // chat.id IS the remoteId; the reload resolves the new chat into a thread
      // whose thread-list item carries `remoteId === chat.id`. switchToThread
      // takes the item.id (= remoteId for remote threads), same contract as
      // SearchPalette's precedent (use-active-identity.ts:29 / A10).
      aui.threads.switchToThread(chat.id);
    },
    [port, projectId, adapterId, aui],
  );
}
