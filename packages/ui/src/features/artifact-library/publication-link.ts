import type { ArtifactDraft } from '@/lib/api/artifacts';
import { ApiRequestError } from '@/lib/api/http';
import { clearReceipt, receiptState, type PublicationReceipt } from '../published-artifacts/publication-receipt';
import type { RecordScope } from '../published-artifacts/scoped-record';
import type { DraftSource } from './draft-source';

type Link = {
  source: DraftSource;
  draft: ArtifactDraft;
  scope: RecordScope;
  receipt: PublicationReceipt;
  signal: AbortSignal;
};

function moved(version: number) {
  return new Error(
    `Version ${version} stays published, but this draft now continues another version. It was not linked.`,
  );
}

export async function linkPublication({ source, draft, scope, receipt, signal }: Link): Promise<ArtifactDraft> {
  const { version } = receipt.base;
  const retry = new Error(
    `Version ${version} is published. Retry the link on the original worker to update your draft.`,
  );
  const latest = await source.get(draft.id).catch(() => {
    throw retry;
  });
  signal.throwIfAborted();
  if (!source.reachesWorker()) throw retry;
  const state = receiptState(latest, receipt);
  if (state !== 'missing') {
    clearReceipt(scope);
    if (state === 'moved') throw moved(version);
    return latest;
  }
  try {
    const updated = await source.markPublished(draft.id, {
      expectedRevision: latest.revision,
      publishedRevision: receipt.revision,
      base: receipt.base,
    });
    clearReceipt(scope);
    return updated;
  } catch (error) {
    if (error instanceof ApiRequestError && error.code === 'artifact_draft_base_conflict') {
      clearReceipt(scope);
      throw moved(version);
    }
    throw retry;
  }
}
