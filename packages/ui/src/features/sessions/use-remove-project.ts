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
import { belongs, scope } from '../chat/outbox/scope';
import { forgetChat } from './new-thread/unsent-in-chat';
import { forgetWaiting } from './new-thread/draft-carry';
import { useNewThreadReady } from './runtime/new-thread-ready-store';
import { useDraftConfigStore } from './runtime/draft-config';
import { purge } from '@/features/chat/outbox/outbox';
import { removeProject } from '@/lib/api/projects';
import { requestConfirm } from '@/lib/confirm-bridge';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerInSentence } from '@/lib/daemon/local-target';
import { mfToast } from '@/lib/toast';
import { removeProjectFromList } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useDaemonPort } from './runtime/daemon-port-context';
import type { SidebarProject } from './sidebar/sidebar-projects';
import { projectChatIds } from './view-model/chat-to-thread-custom';

function whatRemains(project: SidebarProject): string {
  return project.kind === 'named'
    ? 'Its tasks are lost too, and its automations no longer start on their own.'
    : 'Its tasks come back and its automations start again if you add the same folder again.';
}

/** The computer whose copy goes, when the sidebar row stands for copies on several. */
function copyOn({ places }: SidebarProject): string | undefined {
  return places && places.length > 1 ? workerInSentence(getActiveDaemon().label) : undefined;
}

function question(project: SidebarProject, computer: string | undefined) {
  const { name, cloud } = project;
  return {
    title: computer ? `Remove this project from ${computer}?` : 'Remove this project?',
    name,
    body: [
      'Its sessions are stopped and deleted, along with its artifact drafts, its own bots and its instructions.',
      'Files on disk stay. You can’t undo this.',
      whatRemains(project),
      cloud && 'What it shares through Mainframe Cloud stays.',
      computer && 'Its copies on other computers stay.',
    ]
      .filter(Boolean)
      .join(' '),
  };
}

/** Done here too: a socket that is down when the daemon sends `chat.ended` never gets it. */
function forgetUnsent(place: ReturnType<typeof scope>, projectId: string, chatIds: readonly string[]) {
  purge(
    (record) =>
      belongs(record, place) &&
      (record.setup?.projectId === projectId || record.projectId === projectId || chatIds.includes(record.chat)),
  );
  forgetWaiting(place.worker, projectId);
  for (const chat of chatIds) forgetChat({ ...place, chat });
}

function forgetProjectDrafts(place: ReturnType<typeof scope>, projectId: string) {
  for (const [chat, setup] of useDraftConfigStore.getState().drafts)
    if (setup.projectId === projectId) forgetChat({ ...place, chat });
  for (const [chat, init] of useNewThreadReady.getState().initializations)
    if (init.status === 'initializing' && init.projectId === projectId) forgetChat({ ...place, chat });
}

export function useRemoveProject(
  removeProjectFromList: (projectId: string) => void,
  chatIdsOf: (projectId: string) => readonly string[],
): (project: SidebarProject, anchor?: HTMLElement) => Promise<void> {
  const port = useDaemonPort();

  return useCallback(
    async (project: SidebarProject, anchor?: HTMLElement) => {
      const place = scope('', port);
      const current = () => belongs(place, scope('', port));
      const computer = copyOn(project);
      const confirmed = await requestConfirm({
        ...question(project, computer),
        anchor,
        confirmLabel: 'Remove project',
        pendingLabel: 'Removing…',
        destructive: true,
        testid: 'sessions-remove-project-dialog',
        action: async () => {
          if (!current()) throw new Error('You opened another computer meanwhile.');
          // Before the list reloads without them.
          const chatIds = chatIdsOf(project.id);
          await removeProject(port, project.id);
          forgetUnsent(place, project.id, chatIds);
        },
      });
      if (!confirmed || !current()) return;
      forgetProjectDrafts(place, project.id);
      removeProjectFromList(project.id);
      useSidebarPrefs.getState().forgetProject(project.id);
      mfToast.success(computer ? `Project removed from ${computer}` : 'Project removed', {
        description: computer ? `${project.name}. Its copies on other computers stay.` : project.name,
      });
    },
    [port, removeProjectFromList, chatIdsOf],
  );
}

/** The same removal for a project in the sidebar. */
export function useProjectRemoval(): (project: SidebarProject, anchor?: HTMLElement) => void {
  const { threads } = useAui();
  const chatIdsOf = useCallback((id: string) => projectChatIds(threads.getState().threadItems, id), [threads]);
  const remove = useRemoveProject(removeProjectFromList, chatIdsOf);
  return (project, anchor) => void remove(project, anchor);
}
