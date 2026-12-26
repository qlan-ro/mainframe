import { projectSessions, workingIn } from '@/features/sessions/session-folder';
import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';
import { useProjectsStore } from '@/store/projects';

export function useFolderSessions(projectId: string) {
  const entries = useThreadItems();
  const projects = useProjectsStore((s) => s.projects);
  const sessions = projectSessions(entries, projectId);
  const active = (folder?: string) => workingIn(sessions, folder, projects);
  /** Names the folder by a session the lists show, whatever works there. */
  function label(folder: string) {
    const running = active(folder);
    const listed = new Set(listedThreadItemsToSessionItems(entries).map((item) => item.id));
    const shown = running.filter((item) => listed.has(item.id));
    const candidates = shown.length
      ? shown
      : sessions.filter((item) => listed.has(item.id) && item.custom.worktreePath === folder);
    const latest = candidates.sort((a, b) => b.custom.updatedAt - a.custom.updatedAt)[0];
    const parts = [latest && (latest.title || 'Untitled session'), running.length > 0 && 'Working'].filter(Boolean);
    return parts.join(' · ') || undefined;
  }
  return { active, label };
}
