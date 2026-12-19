import { getArtifactDraft, markArtifactPublished, type ArtifactDraft } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import {
  clearReceipt,
  receiptState,
  type PublicationReceipt,
  type ReceiptScope,
} from '../published-artifacts/publication-receipt';

type Link = { draft: ArtifactDraft; scope: ReceiptScope; receipt: PublicationReceipt; signal: AbortSignal };

function moved(version: number) {
  return new Error(
    `Version ${version} stays published, but this draft now continues another version. It was not linked.`,
  );
}

/** Records a landed Cloud version on the current revision; newer local edits stay unpublished until reviewed. */
export async function linkPublication({ draft, scope, receipt, signal }: Link): Promise<ArtifactDraft> {
  const { version } = receipt.base;
  const latest = await getArtifactDraft(draft.projectId, draft.id);
  signal.throwIfAborted();
  if (scope.worker !== getActiveDaemon().id)
    throw new Error(`Version ${version} is published. Return to the original worker to link your draft.`);
  const state = receiptState(latest, receipt);
  if (state !== 'missing') {
    clearReceipt(scope);
    if (state === 'moved') throw moved(version);
    return latest;
  }
  try {
    const updated = await markArtifactPublished(draft.projectId, draft.id, {
      expectedRevision: latest.revision,
      base: receipt.base,
    });
    clearReceipt(scope);
    return updated;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'artifact_draft_base_conflict') {
      clearReceipt(scope);
      throw moved(version);
    }
    throw new Error(`Version ${version} is published. Retry to link the draft on this worker.`);
  }
}
