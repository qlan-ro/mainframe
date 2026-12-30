import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Account } from '../cloud/account';
import { useSharedWork } from '../cloud/workspace';

export type Owned = { account: Account; projects: CloudProject[] };

export function useOwnedProjects(): Owned | undefined {
  const work = useSharedWork();
  const projects = work?.snapshot?.projects.filter((p) => p.role === 'owner') ?? [];
  return work && projects.length ? { account: work.account, projects } : undefined;
}
