import { useMemo } from 'react';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  createCloudArtifactsApi,
  type CloudArtifact,
  type CloudArtifactReview,
} from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';
import { useCloudAccount, type Account } from '../../cloud/account';
import { useSharedWork } from '../../cloud/workspace';
import { createShelf } from './shelf';

export interface SharedLibrary {
  project: CloudProject;
  artifacts: CloudArtifact[];
  reviews: CloudArtifactReview[];
  members: CloudMember[];
}

const shelf = createShelf<Omit<SharedLibrary, 'project'>>();
useCloudAccount.subscribe((now, before) => {
  if (now.account !== before.account) shelf.clear();
});

async function readLibrary(account: Account, projectId: string) {
  const api = createCloudArtifactsApi(account.transport, projectId);
  const [artifacts, reviews, members] = await Promise.all([api.list(), api.reviews(), account.api.members(projectId)]);
  return { artifacts: artifacts.filter((a) => a.projectId === projectId && !a.archived), reviews, members };
}

/** Published artifacts, review requests and member names of the shared projects this person can open. */
export function useSharedLibraries() {
  const work = useSharedWork();
  const account = work?.account;
  const projects = work?.snapshot?.projects;
  // Compared by content: every workspace refresh hands out a new list.
  const listed = JSON.stringify(projects ?? []);
  const sources = useMemo(
    () =>
      account
        ? (JSON.parse(listed) as CloudProject[]).map(({ id, membershipId }) => ({
            key: membershipId,
            load: () => readLibrary(account, id),
            project: { id, signal: account.signal },
          }))
        : [],
    [account, listed],
  );
  const { entries, reload } = shelf.useShelf(sources);
  const libraries = (projects ?? []).flatMap((project, i): SharedLibrary[] => {
    const value = entries[i]?.value;
    return value ? [{ project, ...value }] : [];
  });
  return {
    libraries,
    loading: !!account && (projects ? entries.some((e) => !e) : !work.failed),
    failed: !!work?.failed || entries.some((e) => e?.failed),
    reload,
  };
}
