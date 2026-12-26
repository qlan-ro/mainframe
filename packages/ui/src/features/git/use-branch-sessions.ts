import { useAui, useAuiState } from '@assistant-ui/react';
import { useMemo } from 'react';
import { useProjectsStore } from '@/store/projects';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { projectSessions, sessionFolder, workingIn } from '../sessions/session-folder';
import type { BranchActionsProps } from './use-branch-actions';
import { baseName, isSameWorktree } from './same-worktree';
import { takeTurn } from '@/features/sessions/navigation-turn';

export interface FolderSessions {
  /** The name of the folder this menu works in. */
  folderName: string | undefined;
  /** Its sessions besides the one the menu belongs to. */
  others: number;
}

export function useBranchSessions({ projectId, chatId, folder }: BranchActionsProps) {
  const aui = useAui();
  const threads = useAuiState((s) => s.threads.threadItems);
  const projects = useProjectsStore((s) => s.projects);
  return useMemo(() => {
    const sessions = projectSessions(threads, projectId);
    const current = sessions.find((s) => s.remoteId === chatId);
    const path =
      folder ?? (current ? sessionFolder(current.custom, projects) : projects.find((p) => p.id === projectId)?.path);
    const inFolder = sessions.filter(({ custom }) => !path || sessionFolder(custom, projects) === path);
    const openable = sessions
      .filter(({ custom }) => !custom.worktreeMissing && !custom.delegation && !custom.hiddenAutomationChat)
      .sort((a, b) => b.custom.updatedAt - a.custom.updatedAt);
    const here: FolderSessions = {
      folderName: path && baseName(path),
      others: openable.filter((session) => session !== current && path && inFolder.includes(session)).length,
    };
    function latestIn(worktreePath: string, branch: string): SessionItem | undefined {
      return openable.find(({ custom }) => {
        const known = sessionFolder(custom, projects);
        return known && isSameWorktree({ path: known, branch: custom.branchName }, { path: worktreePath, branch });
      });
    }
    return {
      here,
      latestIn,
      working: workingIn(sessions, path, projects).map(({ title }) => title?.trim() || 'Untitled session'),
      openSession(id: string) {
        takeTurn();
        aui.threads.switchToThread(id);
      },
    };
  }, [aui, threads, projects, projectId, chatId, folder]);
}
