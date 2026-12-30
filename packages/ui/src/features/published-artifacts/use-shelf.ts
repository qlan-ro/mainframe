import { useCallback } from 'react';
import type { LibraryAccess } from '../artifact-library/library-access';
import { useRead } from './requests';

/** The shared half of the library: folders, artifacts and the reviews waiting for this member. */
export function useShelf(access: LibraryAccess | null, visible = true) {
  const api = access?.api;
  const account = access?.account;
  const projectId = access?.project.id;
  const membershipId = access?.project.membershipId;
  const members = useRead(
    useCallback(async () => (account && projectId ? account.api.members(projectId) : []), [account, projectId]),
  );
  const shelf = useRead(
    useCallback(async () => {
      if (!api) return null;
      const [folders, active, archived, reviews] = await Promise.all([
        api.folders(),
        api.list(),
        api.list({ archived: true }),
        api.reviews(),
      ]);
      const waiting = reviews.filter((r) => r.reviewerId === membershipId && !r.reviewedAt);
      return {
        folders,
        active: active.filter((a) => !a.archived),
        archived: archived.filter((a) => a.archived),
        waiting,
      };
    }, [api, membershipId]),
    visible && !!api,
  );
  return {
    ...shelf,
    members: members.value,
    value: members.value ? shelf.value : undefined,
    error: shelf.error ?? members.error,
    reload: shelf.retry,
    retry: () => {
      if (members.error) members.retry();
      shelf.retry();
    },
  };
}

export type Shelf = NonNullable<ReturnType<typeof useShelf>['value']>;
