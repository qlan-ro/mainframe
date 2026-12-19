import type { ArtifactDraftBase, ArtifactDraftSummary } from '@/lib/api/artifacts';

export type ReceiptScope = {
  accountId: string;
  worker: string;
  membershipId: string;
  projectId: string;
  draftId: string;
};
export type PublicationReceipt = { base: ArtifactDraftBase; revision: number };

const PREFIX = 'mainframe:publication-receipt:';
const memory = new Map<string, PublicationReceipt>();

function key(scope: ReceiptScope) {
  return PREFIX + JSON.stringify([scope.accountId, scope.worker, scope.membershipId, scope.projectId, scope.draftId]);
}

function parse(raw: string | null): PublicationReceipt | undefined {
  if (!raw) return undefined;
  try {
    const value = JSON.parse(raw) as Partial<PublicationReceipt>;
    const base = value.base;
    const valid =
      typeof value.revision === 'number' &&
      typeof base?.cloudProjectId === 'string' &&
      typeof base.membershipId === 'string' &&
      typeof base.artifactId === 'string' &&
      typeof base.version === 'number';
    return valid ? (value as PublicationReceipt) : undefined;
  } catch {
    return undefined;
  }
}

function storage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function saveReceipt(scope: ReceiptScope, receipt: PublicationReceipt) {
  memory.set(key(scope), receipt);
  try {
    storage()?.setItem(key(scope), JSON.stringify(receipt));
  } catch {
    // Storage is full or blocked: the in-memory copy still covers this session.
  }
}

export function readReceipt(scope: ReceiptScope) {
  try {
    return parse(storage()?.getItem(key(scope)) ?? null) ?? memory.get(key(scope));
  } catch {
    return memory.get(key(scope));
  }
}

export function clearReceipt(scope: ReceiptScope) {
  memory.delete(key(scope));
  try {
    storage()?.removeItem(key(scope));
  } catch {
    // Nothing to clear when storage is unavailable.
  }
}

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
