import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useRecentChats } from '@/features/recent-chats/recent-chats';
import { useHeldQueue } from '@/features/chat/composer/queue/held-queue-store';
import { useUnsentMessages } from '@/features/chat/composer/unsent/unsent-store';
import { useComposerSegments } from '@/features/chat/composer/segments/segment-store';
import { useDraftContent } from '@/features/chat/composer/draft-content/draft-content-store';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { ALL_SCOPE } from '@/features/automations/data/library-cache';
import { projectTodosKey, useTodosStore } from '@/features/tasks/use-todos-store';
import { useProjectsStore } from '@/store/projects';

export const scopes = {
  ended: 'Ended chats',
  archived: 'Archived chats',
  delegated: 'Finished delegated chats',
  runs: 'Finished automation runs and chats',
  orphans: 'Automation chats with missing runs',
  todos: 'Completed tasks',
};

export type Scope = keyof typeof scopes;

export interface Counts {
  preview: string;
  chats: number;
  archived: number;
  delegated: number;
  runs: number;
  todos: number;
}

function protectedIds() {
  return [
    ...new Set([
      ...useRecentChats.getState().ids,
      ...Object.keys(useHeldQueue.getState().byChat),
      ...Object.keys(useComposerSegments.getState().byThread),
      ...Object.keys(useDraftContent.getState().byThread),
      ...useUnsentMessages.getState().entries.map((row) => row.threadId),
    ]),
  ];
}

export async function cleanup(port: number, scope: Scope, days: number, preview?: string) {
  const target = getActiveDaemon().id;
  const action = preview ? 'delete' : 'preview';
  const counts = await request<Counts>('POST', `${apiBase(port)}/api/cleanup/${action}`, {
    scope,
    days,
    protectedIds: protectedIds(),
    preview,
    confirm: !!preview,
  });
  if (getActiveDaemon().id !== target) throw new Error('The active server changed. Preview again.');
  if (preview && counts.todos > 0) {
    const tasks = useTodosStore.getState();
    for (const { id } of useProjectsStore.getState().projects)
      if (tasks.entries[projectTodosKey(id)]) void tasks.load(port, id);
  }
  if (preview && counts.runs > 0) {
    const store = useAutomationsStore.getState();
    for (const key of Object.keys(store.libraries)) void store.loadLibrary(key === ALL_SCOPE ? null : key);
  }
  return counts;
}
