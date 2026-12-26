import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';

export function useFolderSessions(projectId: string, projectPath?: string) {
  const sessions = listedThreadItemsToSessionItems(useThreadItems()).filter(
    ({ custom }) => custom.projectId === projectId && !custom.noProject,
  );
  const active = (folder?: string) =>
    sessions.filter(
      ({ custom }) =>
        (custom.worktreePath ?? custom.boundProjectPath ?? projectPath) === folder &&
        (custom.isRunning || custom.displayStatus === 'working' || custom.displayStatus === 'waiting'),
    );
  function label(folder: string) {
    const running = active(folder);
    const candidates = running.length ? running : sessions.filter((item) => item.custom.worktreePath === folder);
    const latest = candidates.sort((a, b) => b.custom.updatedAt - a.custom.updatedAt)[0];
    return latest
      ? [latest.title || 'Untitled session', running.length ? 'Working' : ''].filter(Boolean).join(' · ')
      : undefined;
  }
  return { active, label };
}
