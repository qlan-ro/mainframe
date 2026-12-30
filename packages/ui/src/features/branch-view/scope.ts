import type { Account } from '../cloud/account';
import type { useSharedWork } from '../cloud/workspace';

/** One person's seat in one shared project, seen from the local project it is linked to. */
export interface ShareScope {
  localId: string;
  account: Account;
  project: string;
  projectName: string;
  member: string;
}

export function shareScope(
  localId: string | undefined,
  work: ReturnType<typeof useSharedWork>,
): ShareScope | undefined {
  if (!localId || !work?.project) return undefined;
  const { id, name, membershipId } = work.project;
  return { localId, account: work.account, project: id, projectName: name, member: membershipId };
}
