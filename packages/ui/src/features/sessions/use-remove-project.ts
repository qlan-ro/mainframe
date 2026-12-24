/**
 * useRemoveProject — the remove-project orchestration: confirm in-app, ask the
 * daemon to drop the project, then update the list, the sidebar and the toast.
 *
 * The confirmation goes through the app's confirm bridge rather than a browser
 * dialog: the Tauri webview implements no JavaScript confirm panel, so a native
 * call resolves false without rendering and the removal never happens.
 *
 * `removeProjectFromList` is injected rather than pulled from a fresh
 * `useProjects()` call, for testability — `useProjects` now reads the shared
 * `store/projects.ts` store, so any caller's `removeProjectFromList()` updates
 * every mounted consumer.
 */
import { useCallback } from 'react';
import { useAui } from '@assistant-ui/react';
import type { Project } from '@qlan-ro/mainframe-types';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { dropUnsentOf } from '@/features/chat/composer/unsent/unsent-store';
import { removeProject } from '@/lib/api/projects';
import { requestConfirm } from '@/lib/confirm-bridge';
import { mfToast } from '@/lib/toast';
import { useProjectsStore, removeProjectFromList } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useDaemonPort } from './runtime/daemon-port-context';
import { projectChatIds } from './view-model/chat-to-thread-custom';

function whatRemains(project: Project): string {
  return project.kind === 'named'
    ? 'Its tasks are lost too, and its automations no longer start on their own.'
    : 'Its tasks come back and its automations start again if you add the same folder again.';
}

export function useRemoveProject(
  removeProjectFromList: (projectId: string) => void,
  chatIdsOf: (projectId: string) => readonly string[],
): (project: Project) => Promise<void> {
  const port = useDaemonPort();

  return useCallback(
    async (project: Project) => {
      const confirmed = await requestConfirm({
        title: `Remove "${project.name}"?`,
        body: `Its sessions are stopped and deleted. This cannot be undone. Files on disk are not affected. ${whatRemains(project)}`,
        confirmLabel: 'Remove',
        destructive: true,
        testid: 'sessions-remove-project-dialog',
      });
      if (!confirmed) return;

      // Before the list reloads without them.
      const chatIds = chatIdsOf(project.id);
      try {
        await removeProject(port, project.id);
        // Done here too: a socket that is down when the daemon sends `chat.ended` never gets it.
        useHeldQueue.getState().clearProject(project.id, chatIds);
        for (const chatId of chatIds) dropUnsentOf(chatId);
        removeProjectFromList(project.id);
        useSidebarPrefs.getState().forgetProject(project.id);
        mfToast.success('Project removed', { description: project.name });
      } catch (error) {
        console.warn('[sessions] remove project failed', error);
        mfToast.error('Failed to remove project', {
          description: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [port, removeProjectFromList, chatIdsOf],
  );
}

/** The same removal for a listed project, named by its id. */
export function useProjectRemoval(): (projectId: string) => void {
  const { threads } = useAui();
  const chatIdsOf = useCallback((id: string) => projectChatIds(threads.getState().threadItems, id), [threads]);
  const remove = useRemoveProject(removeProjectFromList, chatIdsOf);
  return (projectId) => {
    const project = useProjectsStore.getState().projects.find((p) => p.id === projectId);
    if (project) void remove(project);
  };
}
