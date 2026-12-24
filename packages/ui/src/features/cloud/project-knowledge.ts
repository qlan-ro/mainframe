import { useEffect } from 'react';
import { create } from 'zustand';
import { createCloudKnowledgeApi, type CloudKnowledge } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { CloudError, type CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { useSharedWork } from './workspace';
import type { Account } from './account';

export type ProjectAccess = { account: Account; project: CloudProject };
type State = { access: ProjectAccess; value?: CloudKnowledge; failed?: boolean };
const useKnowledgeStore = create<{ byMember: Map<string, State> }>(() => ({ byMember: new Map() }));
const active = new Map<string, symbol>();

export function rememberKnowledge(access: ProjectAccess, value: CloudKnowledge | undefined) {
  const key = access.project.membershipId;
  if (access.account.signal.aborted) return;
  active.delete(key);
  useKnowledgeStore.setState(({ byMember }) => ({
    byMember: new Map(byMember).set(key, { access, value, failed: !value }),
  }));
}

/** The first instructions of a shared project. When it has some by now, those stay. */
export async function shareInstructions(access: ProjectAccess, instructions: string) {
  const api = createCloudKnowledgeApi(access.account.transport, access.project.id);
  const value = await api.save({ revision: 0, instructions }).catch((error: unknown) => {
    if (error instanceof CloudError && error.status === 409) return api.get();
    throw error;
  });
  rememberKnowledge(access, value);
}

export function forgetKnowledge(account: Account, projects: CloudProject[]) {
  const keep = new Set(projects.map((p) => p.membershipId));
  const map = new Map(useKnowledgeStore.getState().byMember);
  for (const [id, entry] of map) {
    if (entry.access.account === account && !keep.has(id)) {
      map.delete(id);
      active.delete(id);
    }
  }
  useKnowledgeStore.setState({ byMember: map });
}

async function load(access: ProjectAccess) {
  const { account, project } = access;
  const key = project.membershipId;
  const ticket = Symbol();
  active.set(key, ticket);
  if (!useKnowledgeStore.getState().byMember.has(key))
    useKnowledgeStore.setState(({ byMember }) => ({ byMember: new Map(byMember).set(key, { access }) }));
  const value = await createCloudKnowledgeApi(account.transport, project.id)
    .get()
    .catch(() => undefined);
  if (active.get(key) === ticket) rememberKnowledge(access, value);
}

export function useProjectKnowledge(work: ReturnType<typeof useSharedWork>) {
  const account = work?.account;
  const project = work?.project;
  const state = useKnowledgeStore((s) => (project ? s.byMember.get(project.membershipId) : undefined));
  useEffect(() => {
    if (project && account) void load({ project, account });
  }, [project, account]);
  if (!project || !account) return null;
  const entry = state?.access.account === account ? state : undefined;
  return { project, account, value: entry?.value, failed: entry?.failed };
}
