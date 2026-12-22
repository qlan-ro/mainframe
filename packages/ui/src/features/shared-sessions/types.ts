import { CloudError, type CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudShare, CloudShareAudience, CloudShareDetail } from '@qlan-ro/mainframe-client-core/api/cloud-shares';

export interface SharedRow {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  complete: boolean;
}

export interface SharedFrame {
  title: string;
  rows: SharedRow[];
  revision: string;
}

export type SharedStreamEvent = SharedFrame | 'offline' | 'revoked';

export interface SharedSessionPort {
  preview(chatId: string): Promise<SharedFrame>;
  share(chatId: string, reviewedRevision: string, audience: CloudShareAudience, requestId: string): Promise<CloudShare>;
  subscribe(share: CloudShareDetail, receive: (frame: SharedStreamEvent) => void): () => void;
  fork(share: CloudShareDetail, revision: string): Promise<void>;
}

export const ROLE_LABELS: Record<SharedRow['role'], string> = {
  user: 'User',
  assistant: 'Assistant',
  tool: 'Tool',
};

export function formatShareError(error: unknown, fallback: string): string {
  if (error instanceof CloudError && error.message) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

/** The attempt failed and Cloud confirmed its share ended, so its request ID can never be used again. */
export class ShareRolledBack extends Error {}

export function requestSpent(error: unknown): boolean {
  return error instanceof ShareRolledBack || (error instanceof CloudError && error.code === 'share_revoked');
}

export function createShareRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `share-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function memberLabel(members: readonly CloudMember[], membershipId: string, currentId: string): string {
  if (membershipId === currentId) return 'You';
  return members.find((m) => m.membershipId === membershipId)?.name ?? 'Former member';
}

export function audienceSummary(
  share: Pick<CloudShare, 'audience' | 'membershipIds'>,
  members: readonly CloudMember[],
): string {
  if (share.audience === 'project') return 'Whole project';
  const ids = share.membershipIds ?? [];
  if (ids.length === 0) return 'Selected members';
  if (ids.length === 1) {
    const id = ids[0]!;
    return members.find((m) => m.membershipId === id)?.name ?? '1 member';
  }
  return `${ids.length} members`;
}

export function canForkFrame(frame: SharedFrame | null): boolean {
  return Boolean(frame && frame.rows.some((row) => row.complete));
}

export function hasStreamingRow(frame: SharedFrame | null): boolean {
  return Boolean(frame && frame.rows.some((row) => !row.complete));
}

export function formatShareDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
