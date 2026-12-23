import { useCallback } from 'react';
import { boundProject, useDraftMemberships } from '../cloud/workspace';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';

export function available(draft: ArtifactDraftSummary, access: { project?: CloudProject } | null) {
  const base = draft.base;
  return !base || (base.cloudProjectId === access?.project?.id && base.membershipId === access.project.membershipId);
}

/** Whether this person may see a draft that `owner`, the project's id on its worker, holds for local project `projectId`. */
export function useDraftAccess() {
  const { account, memberships } = useDraftMemberships();
  return useCallback(
    (draft: ArtifactDraftSummary, projectId: string, owner: string) => {
      if (draft.projectId !== owner) return false;
      if (!draft.base) return true;
      if (!account || account.signal.aborted) return false;
      const { cloudProjectId: id, membershipId } = draft.base;
      if (boundProject(account, { id, membershipId }) !== projectId) return false;
      return (
        draft.locallyCreated === true ||
        memberships?.some((m) => m.id === id && m.membershipId === membershipId) === true
      );
    },
    [account, memberships],
  );
}

/** `owner` is the project's id on the worker that holds the draft. */
export type DraftVisibility = (draft: ArtifactDraftSummary, owner: string) => boolean;

export function useDraftVisibility(projectId: string): DraftVisibility {
  const visible = useDraftAccess();
  return useCallback((draft, owner) => visible(draft, projectId, owner), [visible, projectId]);
}
