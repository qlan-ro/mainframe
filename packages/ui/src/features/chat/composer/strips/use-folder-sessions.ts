import { projectSessions, workingIn } from '@/features/sessions/session-folder';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';

export interface FolderUse {
  session?: string;
  updatedAt?: number;
  working: boolean;
}

export function useFolderSessions(projectId: string, projectPath?: string) {
  const entries = useThreadItems();
  const projects = projectPath ? [{ id: projectId, path: projectPath }] : [];
  const sessions = projectSessions(entries, projectId);
  const active = (folder?: string) => workingIn(sessions, folder, projects);
  /** The last session the lists show for the folder, and whether anything works there. */
  function lastUse(folder: string): FolderUse {
    const running = active(folder);
    const listed = new Set(listedThreadItemsToSessionItems(entries).map((item) => item.id));
    const shown = running.filter((item) => listed.has(item.id));
    const candidates = shown.length
      ? shown
      : sessions.filter((item) => listed.has(item.id) && item.custom.worktreePath === folder);
    const latest = candidates.sort((a, b) => b.custom.updatedAt - a.custom.updatedAt)[0];
    return {
      session: latest && (latest.title || 'Untitled session'),
      updatedAt: latest?.custom.updatedAt,
      working: running.length > 0,
    };
  }
  return { active, lastUse };
}
