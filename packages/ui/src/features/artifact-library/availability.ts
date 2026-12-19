import { boundProject, useDraftMemberships } from '../cloud/workspace';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';

export function available(draft: ArtifactDraftSummary, access: { project?: CloudProject } | null) {
  const base = draft.base;
  return !base || (base.cloudProjectId === access?.project?.id && base.membershipId === access.project.membershipId);
}

export function useDraftVisibility(projectId: string) {
  const { account, memberships } = useDraftMemberships();
  return (draft: ArtifactDraftSummary) => {
    if (draft.projectId !== projectId) return false;
    if (!draft.base) return true;
    if (!account || account.signal.aborted) return false;
    const { cloudProjectId: id, membershipId } = draft.base;
    if (boundProject(account, { id, membershipId }) !== projectId) return false;
    return (
      draft.locallyCreated === true || memberships?.some((m) => m.id === id && m.membershipId === membershipId) === true
    );
  };
}
