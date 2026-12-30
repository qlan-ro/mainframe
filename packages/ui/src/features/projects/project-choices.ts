/**
 * Pins and hidden projects belong to the worker that has the project, so the phone and other windows show the same.
 * The sidebar reads its own copy, which also works while a worker is away. Per project it is remembered what the worker
 * last said: what differs from that on the worker was changed elsewhere, and what differs from it here is still to be sent.
 */
import { useEffect } from 'react';
import type { Project } from '@qlan-ro/mainframe-types';
import type { ProjectPlace } from '@qlan-ro/mainframe-client-core/api/projects';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { daemonWs } from '@/lib/daemon/ws-client';
import { placeKey } from '@/store/project-names';
import { onProjectsListed, reloadProjects, useProjectsStore } from '@/store/projects';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { workerApi } from './placement/worker-client';

const FRESH: Required<ProjectPlace> = { pinned: false, hidden: false };

/** What a worker said is being taken over, which is nothing to send back until all of it is. */
let taking = false;
const sending = new Set<string>();
/** When each project's own change arrived. A list asked for before that is older than it. */
const settledAt = new Map<string, number>();
/** One at a time per worker, so pins arrive in their order. */
const lines = new Map<string, Promise<void>>();

function placeHere(projectId: string): Required<ProjectPlace> {
  const { pinnedProjects, hiddenProjects } = useSidebarPrefs.getState();
  return { pinned: pinnedProjects.includes(projectId), hidden: hiddenProjects.includes(projectId) };
}

const same = (a: Required<ProjectPlace>, b: Required<ProjectPlace>) => a.pinned === b.pinned && a.hidden === b.hidden;

async function send(key: string, workerId: string, projectId: string): Promise<void> {
  const place = placeHere(projectId);
  try {
    await (await workerApi(workerId)).setProjectPlace(projectId, place);
    if (useSidebarPrefs.getState().onWorkers[key]) useSidebarPrefs.getState().workerSaid({ [key]: place });
  } catch (error) {
    // It is sent again when the worker lists its projects next.
    console.warn('[projects/project-choices] could not save where a project stands', error);
    sending.delete(key);
    return;
  }
  sending.delete(key);
  settledAt.set(key, performance.now());
  sendChoices(workerId);
}

/** Sends what the workers don't have yet, for one worker or for all that listed their projects. */
function sendChoices(only?: string): void {
  const { onWorkers, pinnedProjects } = useSidebarPrefs.getState();
  const waiting = Object.entries(onWorkers).flatMap(([key, said]) => {
    const [workerId = '', projectId = ''] = key.split('\n');
    const skip = (only !== undefined && only !== workerId) || sending.has(key) || same(said, placeHere(projectId));
    return skip ? [] : [{ key, workerId, projectId }];
  });
  waiting.sort((a, b) => pinnedProjects.indexOf(a.projectId) - pinnedProjects.indexOf(b.projectId));
  for (const { key, workerId, projectId } of waiting) {
    sending.add(key);
    const before = lines.get(workerId) ?? Promise.resolve();
    lines.set(
      workerId,
      before.then(() => send(key, workerId, projectId)),
    );
  }
}

/** Takes over what changed elsewhere since the worker last listed its projects. `asked` is when this list was asked for. */
export function takeProjectChoices(workerId: string, projects: readonly Project[], asked: number): void {
  const prefs = useSidebarPrefs.getState();
  const [pinned, hiddenBefore] = [prefs.pinnedProjects, prefs.hiddenProjects];
  taking = true;
  const said: Record<string, Required<ProjectPlace>> = {};
  const inPinOrder = [...projects].sort((a, b) => (a.pinnedAt ?? '').localeCompare(b.pinnedAt ?? ''));
  for (const { id, pinnedAt, hidden = false } of inPinOrder) {
    const key = placeKey(workerId, id);
    if (sending.has(key) || (settledAt.get(key) ?? 0) > asked) continue;
    const before = prefs.onWorkers[key] ?? FRESH;
    said[key] = { pinned: pinnedAt !== undefined, hidden };
    if (said[key].pinned !== before.pinned) prefs.setProjectPinned(id, said[key].pinned);
    if (hidden !== before.hidden) prefs.setProjectsHidden([id], hidden);
  }
  prefs.workerSaid(said);
  taking = false;
  const now = useSidebarPrefs.getState();
  // The same project on another worker follows.
  const changed = now.pinnedProjects !== pinned || now.hiddenProjects !== hiddenBefore;
  sendChoices(changed ? undefined : workerId);
}

/** Keeps the sidebar's pins and hidden projects the same as on the workers. */
export function useProjectChoices(port: number): void {
  useEffect(() => {
    const { listed, projects } = useProjectsStore.getState();
    if (listed) takeProjectChoices(getActiveDaemon().id, projects, 0);
    const stops = [
      onProjectsListed(takeProjectChoices),
      useSidebarPrefs.subscribe((now, before) => {
        const moved = now.pinnedProjects !== before.pinnedProjects || now.hiddenProjects !== before.hiddenProjects;
        if (moved && !taking) sendChoices();
      }),
      daemonWs.onEvent((event) => {
        if (event.type === 'project.changed') void reloadProjects(port);
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [port]);
}
