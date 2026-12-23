import type { ArtifactDraftBase, ArtifactDraftSummary } from '@/lib/api/artifacts';
import { scopedRecord } from './scoped-record';

export type PublicationReceipt = { base: ArtifactDraftBase; revision: number };

const receipts = scopedRecord<PublicationReceipt>(
  'mainframe:publication-receipt:',
  ({ base, revision }) =>
    typeof revision === 'number' &&
    typeof base?.cloudProjectId === 'string' &&
    typeof base.membershipId === 'string' &&
    typeof base.artifactId === 'string' &&
    typeof base.version === 'number',
);
export const { save: saveReceipt, read: readReceipt, clear: clearReceipt } = receipts;

/** missing: the draft still needs this link; linked: it already records this or a later version; moved: it continues another artifact. */
export function receiptState(draft: Pick<ArtifactDraftSummary, 'base'>, { base }: PublicationReceipt) {
  const known = draft.base;
  if (!known) return 'missing' as const;
  const same =
    known.cloudProjectId === base.cloudProjectId &&
    known.membershipId === base.membershipId &&
    known.artifactId === base.artifactId;
  if (!same) return 'moved' as const;
  return known.version >= base.version ? ('linked' as const) : ('missing' as const);
}
