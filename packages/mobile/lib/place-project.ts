import { createProjectsApi, type ProjectPlace } from '@qlan-ro/mainframe-client-core/api/projects';
import { showProjectPlace } from '../hooks/useWorkers';
import { showToast } from '../store/toast';
import type { ProjectGroup } from './project-groups';
import { workerClient } from './worker-client';

const WAIT_MS = 8000;

const verb = ({ pinned, hidden }: ProjectPlace) =>
  pinned !== undefined ? (pinned ? 'pin' : 'unpin') : hidden ? 'hide' : 'show';

/** Pins or hides a project on every worker that has it. The desktop reads it from there. */
export async function placeProject(group: ProjectGroup, place: ProjectPlace): Promise<void> {
  // A pin on a hidden project would not show.
  const change = place.pinned ? { ...place, hidden: false } : place;
  const pin = change.pinned === undefined ? {} : { pinnedAt: change.pinned ? new Date().toISOString() : undefined };
  const shown = { ...pin, ...(change.hidden === undefined ? {} : { hidden: change.hidden }) };
  const failed: string[] = [];
  await Promise.all(
    group.targets.map(async ({ worker: { server, origin, listing }, projectId }) => {
      const before = listing?.projects.find(({ id }) => id === projectId);
      showProjectPlace(origin, projectId, shown);
      try {
        const { http, request } = await workerClient(server, WAIT_MS);
        await createProjectsApi(http, request).setProjectPlace(0, projectId, change);
        // A list asked for before the change may have arrived meanwhile.
        showProjectPlace(origin, projectId, shown);
      } catch {
        failed.push(server.label);
        showProjectPlace(origin, projectId, { pinnedAt: before?.pinnedAt, hidden: before?.hidden });
      }
    }),
  );
  if (failed.length > 0) showToast(`Couldn’t ${verb(place)} ${group.name} on ${failed.join(' and ')}`);
}
