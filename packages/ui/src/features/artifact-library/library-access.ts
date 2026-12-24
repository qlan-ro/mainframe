import {
  createCloudArtifactsApi,
  type CloudArtifact,
  type CloudArtifactsApi,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { importArtifactDraft, type ArtifactDraftBase } from '@/lib/api/artifacts';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import type { Account } from '../cloud/account';
import { useCloudView } from '../cloud/view';
import { boundProject, hasLocalBinding, useSharedWork } from '../cloud/workspace';

const clients = new WeakMap<Account, Map<string, CloudArtifactsApi>>();

function client(account: Account, project: CloudProject) {
  const map = clients.get(account) ?? new Map<string, CloudArtifactsApi>();
  const api = map.get(project.membershipId) ?? createCloudArtifactsApi(account.transport, project.id);
  map.set(project.membershipId, api);
  clients.set(account, map);
  return api;
}

/** `access` is what Cloud confirms now. `open` stays through an outage, for the artifact already on screen. */
export function useLibraryAccess(projectId: string) {
  const work = useSharedWork(projectId);
  if (!work?.openProject || !work.open) return { access: null, open: null };
  const { account, openProject: project } = work;
  const issues = work.open.issues.filter((i) => i.projectId === project.id);
  const open = { account, project, issues, api: client(account, project) };
  return { access: work.project ? open : null, open };
}

/** Why nobody can publish from this project right now; undefined once they can. */
export function usePublishBlock(projectId: string) {
  const work = useSharedWork(projectId);
  if (!work) return 'Sign in to publish';
  if (work.project) return undefined;
  return hasLocalBinding(projectId) ? PROJECT_AWAY : 'Invite people to this project to publish';
}

export const PROJECT_AWAY = 'This shared project isn’t available right now';

/** Why a shared project's published artifacts are missing for now, when the person still has a seat in it. */
export function useWaitingForCloud(projectId: string) {
  const view = useCloudView();
  if (view.state !== 'saved' || !view.known.projects.some((p) => boundProject(view.known, p) === projectId)) return;
  return view.reason === 'offline'
    ? 'Couldn’t reach Mainframe Cloud. Published artifacts are back when it answers.'
    : 'Sign in again to see the published artifacts.';
}

export type LibraryAccess = NonNullable<ReturnType<typeof useLibraryAccess>['open']>;

export function publishedBase(project: CloudProject, artifactId: string, version: number): ArtifactDraftBase {
  return { cloudProjectId: project.id, membershipId: project.membershipId, artifactId, version };
}

/** A private draft from one published version, on the worker the app is connected to. */
export async function startDraft(access: LibraryAccess, projectId: string, artifact: CloudArtifact, version: number) {
  const { account, api, project } = access;
  const worker = getActiveDaemon().id;
  const { bundle } = await api.version({ artifactId: artifact.id, version });
  account.signal.throwIfAborted();
  if (worker !== getActiveDaemon().id)
    throw new Error('The active worker changed. Open the artifact again to edit it.');
  // The base is the latest version even when restoring an older one: that is what publishing replaces.
  const draft = await importArtifactDraft(projectId, {
    ...bundle,
    base: publishedBase(project, artifact.id, artifact.latestVersion),
    sameFiles: version === artifact.latestVersion,
  });
  account.signal.throwIfAborted();
  return draft;
}
