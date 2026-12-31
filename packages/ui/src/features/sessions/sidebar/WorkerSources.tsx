import { useReadMarks } from '../read-marks';
import { unreadSessions } from '../use-read-state';
/** Publishes the sessions of the person's other workers to the sidebar, each under its project. Draws nothing. */
import { useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useWithoutConsults } from '../../projects/consults/consult-chats';
import type { LinkedTreeRow } from '../../projects/project-tree';
import type { SessionRef } from '../navigation-turn';
import { workerRowKey } from '../new-thread/column-guest';
import { useOwnListReady, useSessionWorkerIds } from '../runtime/use-worker-index';
import { botOfChat, sessionRef, useWorkerSessions, type WorkerEntry } from '../runtime/worker-sessions';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sessionStatus } from '../view-model/session-status';
import { usePublishLinkedChats } from './linked-chats';
import type { SidebarProject } from './sidebar-projects';
import { useOpenWorkerSession } from './use-open-worker-session';

type Open = (session: SessionRef) => void;

/** A bot has no row of its own (D68), except while it is doing something. Home never has. */
function toRow(
  workerId: string,
  entry: WorkerEntry,
  item: SessionItem,
  open: Open,
  unread: ReadonlySet<string>,
): LinkedTreeRow[] {
  const bot = botOfChat(entry, item.id);
  const status = sessionStatus(item.custom);
  const state = status === 'idle' && unread.has(item.id) ? 'unread' : status;
  if (bot && ((item.custom.noProject && bot.coordinator) || state === 'idle' || !entry.online)) return [];
  return [
    {
      kind: 'linked',
      key: workerRowKey(workerId, item.id),
      title: bot?.name ?? item.title ?? 'Untitled session',
      bot: !!bot,
      face: !!bot && !bot.coordinator,
      state,
      offline: !entry.online,
      updatedAt: item.custom.updatedAt,
      session: { workerId, item },
      open: () => open(sessionRef(workerId, item)),
    },
  ];
}

function Publish({ source, projectId, rows }: { source: string; projectId: string; rows: LinkedTreeRow[] }) {
  usePublishLinkedChats(source, projectId, rows);
  return null;
}

function WorkerSource({ workerId, projects }: { workerId: string; projects: readonly SidebarProject[] }) {
  const entry = useWorkerSessions((s) => s.workers[workerId]);
  const open = useOpenWorkerSession();
  const marks = useReadMarks();
  const withoutConsults = useWithoutConsults(workerId);
  const rowOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const { id, places = [] } of projects)
      for (const place of places) if (place.workerId === workerId) map.set(place.projectId, id);
    return map;
  }, [projects, workerId]);
  const byRow = useMemo(() => {
    const out = new Map<string, LinkedTreeRow[]>();
    if (!entry) return out;
    const unread = unreadSessions(marks, workerId, entry.items);
    for (const item of withoutConsults(entry.items)) {
      const id = (!item.custom.noProject && rowOf.get(item.custom.projectId)) || NO_PROJECT;
      const rows = toRow(workerId, entry, item, open, unread);
      if (rows.length > 0) out.set(id, [...(out.get(id) ?? []), ...rows]);
    }
    return out;
  }, [entry, withoutConsults, rowOf, open, workerId, marks]);
  return [...byRow].map(([id, rows]) => (
    <Publish key={id} source={`worker:${workerId}:${id}`} projectId={id} rows={rows} />
  ));
}

export function WorkerSources({ projects }: { projects: readonly SidebarProject[] }) {
  const active = getActiveDaemon().id;
  const ready = useOwnListReady();
  return useSessionWorkerIds()
    .filter((id) => id !== active || !ready)
    .map((id) => <WorkerSource key={id} workerId={id} projects={projects} />);
}
