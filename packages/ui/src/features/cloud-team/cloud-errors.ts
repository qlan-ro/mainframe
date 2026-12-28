import { CloudError, type CloudIssue, type CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';

export type IssueStatus = CloudIssue['status'];

export const UNASSIGNED = '__unassigned__';

export const ISSUE_STATUS_LABELS: Record<IssueStatus, string> = {
  open: 'Open',
  in_progress: 'In progress',
  done: 'Done',
};

export function formatCloudError(error: unknown, fallback: string): string {
  if (error instanceof CloudError) return error.message || fallback;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isRevisionConflict(error: unknown): boolean {
  return error instanceof CloudError && (error.status === 409 || error.code === 'stale_revision');
}

export function memberNameByMembership(
  members: readonly CloudMember[],
  membershipId: string | null,
  fallback = 'Former member',
): string {
  if (!membershipId) return 'Unassigned';
  return members.find((m) => m.membershipId === membershipId)?.name ?? fallback;
}

/** A member's name, or "You" for the person reading. */
export function nameOrYou(members: readonly CloudMember[], membershipId: string | null, self: string): string {
  return membershipId === self ? 'You' : memberNameByMembership(members, membershipId);
}

/** A member in a list of people, where the person reading keeps their name so others recognise it. */
export function memberLabel({ name, membershipId }: Pick<CloudMember, 'name' | 'membershipId'>, self: string): string {
  return membershipId === self ? `${name} (you)` : name;
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
