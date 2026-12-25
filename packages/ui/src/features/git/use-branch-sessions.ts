import { useAui, useAuiState } from '@assistant-ui/react';
import { useMemo } from 'react';
import { useProjectsStore } from '@/store/projects';
import { regularThreadItemsToSessionItems, type SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { sessionFolder } from '../sessions/session-folder';
import type { BranchActionsProps } from './use-branch-actions';

export function useBranchSessions({ projectId, chatId, folder }: BranchActionsProps) {
  const aui = useAui();
  const threads = useAuiState((s) => s.threads.threadItems);
  const projects = useProjectsStore((s) => s.projects);
  return useMemo(() => {
    const sessions = regularThreadItemsToSessionItems(threads).filter(
      (s) => s.custom.projectId === projectId && !s.custom.moved,
    );
    const current = sessions.find((s) => s.remoteId === chatId);
    const path =
      folder ?? (current ? sessionFolder(current.custom, projects) : projects.find((p) => p.id === projectId)?.path);
    const latest = new Map<string, SessionItem>();
    let working = false;
    for (const session of sessions) {
      const { custom } = session;
      const location = sessionFolder(custom, projects);
      if ((location === path || !path) && (custom.isRunning || custom.displayStatus === 'working')) working = true;
      if (!location || custom.worktreeMissing || custom.delegation || custom.hiddenAutomationChat) continue;
      if ((latest.get(location)?.custom.updatedAt ?? -1) < custom.updatedAt) latest.set(location, session);
    }
    return { latest, working, openSession: (id: string) => void aui.threads.switchToThread(id) };
  }, [aui, threads, projects, projectId, chatId, folder]);
}
