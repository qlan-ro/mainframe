import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { ArtifactDraftSummary } from '@/lib/api/artifacts';

export function available(draft: ArtifactDraftSummary, access: { project?: CloudProject } | null) {
  const base = draft.base;
  return !base || (base.cloudProjectId === access?.project?.id && base.membershipId === access.project.membershipId);
}
