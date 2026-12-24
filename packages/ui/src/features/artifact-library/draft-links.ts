/**
 * Personal workers whose private drafts a project may browse: only through a
 * confirmed Run on binding, in either direction, or one unambiguous hop
 * through This Mac. Project workers never appear. Ids only, no names matched.
 */
import type { listWorkerBindings } from '@/features/sessions/run-on/worker-bindings';
import { LOCAL_WORKER } from '@/features/projects/placement/placement-store';
import { isWorkspace } from '@/lib/daemon/workspace';

export interface DraftLink {
  workerId: string;
  projectId: string;
}

type Binding = ReturnType<typeof listWorkerBindings>[number];

function neighbours(bindings: Binding[], workerId: string, projectId: string): DraftLink[] {
  const links: DraftLink[] = [];
  for (const b of bindings) {
    if (b.originWorkerId === workerId && b.originProjectId === projectId)
      links.push({ workerId: b.workerId, projectId: b.workerProjectId });
    if (b.workerId === workerId && b.workerProjectId === projectId)
      links.push({ workerId: b.originWorkerId, projectId: b.originProjectId });
  }
  return links.filter((l) => l.workerId !== workerId && !isWorkspace(l.workerId));
}

function viaThisMac(bindings: Binding[], activeId: string, direct: DraftLink[]): DraftLink[] {
  if (activeId === LOCAL_WORKER) return [];
  const mac = new Set(direct.filter((l) => l.workerId === LOCAL_WORKER).map((l) => l.projectId));
  if (mac.size !== 1) return [];
  const [macProject] = mac;
  return neighbours(bindings, LOCAL_WORKER, macProject!).filter((l) => l.workerId !== activeId);
}

/** One project per worker, or the worker is left out as ambiguous. */
export function resolveDraftLinks(
  bindings: Binding[],
  activeId: string,
  projectId: string,
  paired: (workerId: string) => boolean,
): DraftLink[] {
  if (isWorkspace(activeId)) return [];
  const direct = neighbours(bindings, activeId, projectId);
  const projects = new Map<string, Set<string>>();
  for (const link of [...direct, ...viaThisMac(bindings, activeId, direct)]) {
    const set = projects.get(link.workerId) ?? new Set<string>();
    projects.set(link.workerId, set.add(link.projectId));
  }
  return [...projects]
    .filter(([workerId, set]) => set.size === 1 && paired(workerId))
    .map(([workerId, set]) => ({ workerId, projectId: [...set][0]! }));
}
