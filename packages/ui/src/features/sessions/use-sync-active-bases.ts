import { useEffect } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { activeLaunchScope } from '@/lib/launch-scope';
import { useActiveBasesStore } from '@/store/active-bases-store';
import type { ActiveIdentity } from './use-active-identity';

/** Tells the code outside React, such as the intent subscriber, where the session on screen works. */
export function useSyncActiveBases(port: number, identity: ActiveIdentity): void {
  const { worktreePath, projectPath, projectId, chatId, draftFolder } = identity;
  const daemonId = getActiveDaemon().id;
  const setActiveBases = useActiveBasesStore((s) => s.setActiveBases);
  useEffect(() => {
    setActiveBases(
      projectId ? { worktreePath, projectPath } : {},
      activeLaunchScope(projectId, worktreePath, projectPath),
      projectId ? { projectId, chatId, draftFolder, daemonId, port } : null,
    );
  }, [projectId, chatId, draftFolder, daemonId, port, worktreePath, projectPath, setActiveBases]);
}
