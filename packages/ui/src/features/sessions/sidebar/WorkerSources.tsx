/** Publishes the sessions of the person's other workers to the sidebar, each under its project. Draws nothing. */
import { useMemo } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useSessionFilters } from '@/store/session-filters';
import { NO_PROJECT } from '../../projects/no-project';
import { useWithoutConsults } from '../../projects/consults/consult-chats';
import type { LinkedTreeRow } from '../../projects/project-tree';
import { applySessionFilters } from '../filter/apply-session-filters';
import type { SessionRef } from '../navigation-turn';
import { workerRowKey } from '../new-thread/column-guest';
import { useOwnListReady, useSessionWorkerIds } from '../runtime/use-worker-index';
import { sessionRef, useWorkerSessions, type WorkerEntry } from '../runtime/worker-sessions';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sessionStatus } from '../view-model/session-status';
import { usePublishLinkedChats } from './linked-chats';
import type { SidebarProject } from './sidebar-projects';
import { useOpenWorkerSession } from './use-open-worker-session';

const EVERY_PROJECT: ReadonlySet<string> = new Set();

type Open = (session: SessionRef) => void;

/** A bot has no row of its own (D68), except while it is doing something. */
function toRow(workerId: string, entry: WorkerEntry, item: SessionItem, open: Open): LinkedTreeRow[] {
  const bot = entry.bots[item.id];
  const status = sessionStatus(item.custom);
  const state = status === 'idle' && entry.unread.includes(item.id) ? 'unread' : status;
  if (bot && (state === 'idle' || !entry.online)) return [];
  return [
    {
      kind: 'linked',
      key: workerRowKey(workerId, item.id),
      title: bot?.name ?? item.title ?? 'Untitled session',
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
  const withoutConsults = useWithoutConsults(workerId);
  const { statusFilter, selectedTags, selectedSynthetic } = useSessionFilters();
  const rowOf = useMemo(() => {
    const map = new Map<string, string>();
    for (const { id, places = [] } of projects)
      for (const place of places) if (place.workerId === workerId) map.set(place.projectId, id);
    return map;
  }, [projects, workerId]);
  const byRow = useMemo(() => {
    const out = new Map<string, LinkedTreeRow[]>();
    if (!entry) return out;
    const filters = { filterProjectIds: EVERY_PROJECT, statusFilter, selectedTags, selectedSynthetic };
    for (const item of applySessionFilters(withoutConsults(entry.items), filters)) {
      const id = (!item.custom.noProject && rowOf.get(item.custom.projectId)) || NO_PROJECT;
      const rows = toRow(workerId, entry, item, open);
      if (rows.length > 0) out.set(id, [...(out.get(id) ?? []), ...rows]);
    }
    return out;
  }, [entry, withoutConsults, rowOf, open, workerId, statusFilter, selectedTags, selectedSynthetic]);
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
