import { useEffect } from 'react';
import { isOpenHandoff } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { HandoffProposal } from '@qlan-ro/mainframe-types';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { botOfChat, useWorkerSessions, type WorkerEntry } from '../../sessions/runtime/worker-sessions';
import { homeKey, type HomeRef } from '../placement/consult-links';
import { workerApi } from '../placement/worker-client';
import { putHandoffs, useAllHandoffs } from './pending-handoffs';

/** A coordinator's conversation. `stamp` moves with everything that happens in it. */
interface Home extends HomeRef {
  coordinator: string;
  project?: string;
  running: boolean;
  stamp: string;
}

export interface Proposal {
  home: HomeRef;
  coordinator: string;
  project?: string;
  /** Its chat is not on the active worker. */
  elsewhere: boolean;
  row: HandoffProposal;
}

/** The last state each conversation was read in, so an idle one is never read twice. */
const read = new Map<string, string>();

function homesOn([workerId, { online, items, bots, projects }]: [string, WorkerEntry]): Home[] {
  if (!online) return [];
  return items.flatMap(({ id, custom }) => {
    const bot = botOfChat({ bots }, id);
    if (!bot?.coordinator) return [];
    const running = custom.isRunning === true || custom.displayStatus === 'working';
    return [
      {
        workerId,
        projectId: custom.projectId,
        chatId: id,
        coordinator: bot.name,
        project: projects.find((p) => p.id === custom.projectId)?.name,
        running,
        stamp: `${custom.updatedAt}:${running}`,
      },
    ];
  });
}

async function refresh(home: Home) {
  const key = homeKey(home);
  read.set(key, home.stamp);
  try {
    putHandoffs(home, await (await workerApi(home.workerId)).handoffs(home.projectId, home.chatId));
  } catch (error) {
    if (read.get(key) === home.stamp) read.delete(key);
    console.warn('[projects/proposals] could not read what a coordinator proposed', error);
  }
}

/** Every proposal that waits for this person's decision, on each of their workers that answers. */
export function usePendingProposals(): Proposal[] {
  const workers = useWorkerSessions((s) => s.workers);
  const lists = useAllHandoffs();
  const homes = Object.entries(workers).flatMap(homesOn);
  const state = JSON.stringify(homes);
  useEffect(() => {
    const refreshAll = (again: boolean) => {
      for (const home of JSON.parse(state) as Home[])
        if (!home.running && (again || read.get(homeKey(home)) !== home.stamp)) void refresh(home);
    };
    refreshAll(false);
    // Another device may have decided meanwhile.
    const focused = () => refreshAll(true);
    window.addEventListener('focus', focused);
    return () => window.removeEventListener('focus', focused);
  }, [state]);
  return homes.flatMap(({ workerId, projectId, chatId, coordinator, project }) => {
    const home = { workerId, projectId, chatId };
    const rows = lists[homeKey(home)]?.filter(isOpenHandoff) ?? [];
    return rows.map((row) => ({ home, coordinator, project, elsewhere: workerId !== getActiveDaemon().id, row }));
  });
}
