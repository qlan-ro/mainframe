import { useMemo } from 'react';
import { placedName } from '@qlan-ro/mainframe-client-core/sessions/view-model/placed-name';
import { useProjectsStore } from '@/store/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { botOfChat, useWorkerSessions, type WorkerList } from '../sessions/runtime/worker-sessions';
import type { SessionItem } from '../sessions/view-model/chat-to-thread-custom';
import { directBot, useDirectory } from './bot-listings';

type Named = Pick<SessionItem, 'id' | 'remoteId' | 'title'> & { custom: Pick<SessionItem['custom'], 'projectId'> };

const projectOf = (projects: readonly { id: string; name: string }[], { custom }: Named) =>
  projects.find(({ id }) => id === custom.projectId)?.name;

/** What a session on another worker is called there. */
export function workerSessionName(list: Pick<WorkerList, 'bots' | 'projects'> | undefined, item: Named) {
  const bot = botOfChat(list, item.remoteId ?? item.id);
  return bot ? placedName(bot.name, projectOf(list!.projects, item)) : item.title;
}

/** The name of a bot's chat on this worker. Undefined for any other chat. */
export function usePlacedBot(chatId: string, projectId?: string) {
  const name = useDirectory((s) => directBot(s.entries, chatId)?.name);
  const project = useProjectsStore((s) => s.projects.find(({ id }) => id === projectId)?.name);
  return name && placedName(name, project);
}

/** Names any session, on any worker, for a place that isn't grouped by project. */
export function useSessionName() {
  const entries = useDirectory((s) => s.entries);
  const projects = useProjectsStore((s) => s.projects);
  const workers = useWorkerSessions((s) => s.workers);
  return useMemo(
    () =>
      (item: Named, workerId?: string): string | undefined => {
        if (workerId && workerId !== getActiveDaemon().id) return workerSessionName(workers[workerId], item);
        const bot = directBot(entries, item.remoteId ?? item.id);
        return bot ? placedName(bot.name, projectOf(projects, item)) : item.title;
      },
    [entries, projects, workers],
  );
}

export function useNamedSessions(items: SessionItem[]): SessionItem[] {
  const nameOf = useSessionName();
  return useMemo(() => items.map((item) => ({ ...item, title: nameOf(item) })), [items, nameOf]);
}
