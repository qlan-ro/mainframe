import { useThreadItems } from '@/features/sessions/runtime/use-thread-items';
import { listedThreadItemsToSessionItems } from '@/features/sessions/view-model/task-chats';

export function useFolderSessions(projectId: string, projectPath?: string) {
  const sessions = listedThreadItemsToSessionItems(useThreadItems()).filter(
    ({ custom }) => custom.projectId === projectId && !custom.noProject,
  );
  return (folder?: string) =>
    sessions.filter(
      ({ custom }) =>
        (custom.worktreePath ?? custom.boundProjectPath ?? projectPath) === folder &&
        (custom.isRunning || custom.displayStatus === 'working' || custom.displayStatus === 'waiting'),
    );
}
