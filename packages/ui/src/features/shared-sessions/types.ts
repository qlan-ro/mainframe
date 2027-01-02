import { CloudError, type CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { Peer } from '@qlan-ro/mainframe-client-core/api/cloud-relay';
import { listNames, memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { CloudShare, CloudShareAudience } from '@qlan-ro/mainframe-client-core/api/cloud-shares';

export { listNames, memberName };

/** What a share is called in a list. */
export const shareTitle = ({ title }: Pick<CloudShare, 'title'>) => title ?? 'Shared session';

export interface SharedRow {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  complete: boolean;
  /** Of a step. Missing from an older worker: unknown. */
  failed?: boolean;
}

export interface SharedFrame {
  title: string;
  rows: SharedRow[];
  revision: string;
}

/**
 * Where a viewer stands without a conversation to show. `offline`: the sharer's worker doesn't answer.
 * `disconnected`: Cloud doesn't, so access can't be checked. `ended`: no longer shared with this person.
 * `changed`: the session became another conversation, which ended the share. `removed`: this person lost the project.
 */
export type FollowStatus = 'connecting' | 'offline' | 'disconnected' | 'ended' | 'changed' | 'removed';

/** A refusal means one of the two people doesn't trust the other's device yet. */
export type SharedStreamEvent = SharedFrame | FollowStatus | RelayRefusal;

export function isFrame(event: SharedStreamEvent): event is SharedFrame {
  return typeof event === 'object' && 'rows' in event;
}

/** Following a teammate's session. */
export interface FollowPort {
  subscribe: (share: CloudShare, receive: (event: SharedStreamEvent) => void) => () => void;
  fork: (share: CloudShare, revision: string) => Promise<void>;
  /** Trusts the sharer's device. Subscribe again to open the session with it. */
  trust: (peer: Peer) => Promise<void>;
}

/** Managing the share of one's own session. */
export interface ShareControls {
  share: (chatId: string, audience: CloudShareAudience, requestId: string) => Promise<void>;
  change: (share: CloudShare, audience: CloudShareAudience) => Promise<void>;
  stop: (share: CloudShare) => Promise<void>;
  /** The share as Cloud has it now; null once it ended. */
  latest: (share: CloudShare) => Promise<CloudShare | null>;
}

export function formatShareError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

/** The attempt failed and Cloud confirmed its share ended, so its request ID can never be used again. */
export class ShareRolledBack extends Error {}

export function requestSpent(error: unknown): boolean {
  return error instanceof ShareRolledBack || (error instanceof CloudError && error.code === 'share_revoked');
}

/** Someone changed or ended the share since it was read. */
export function shareOutdated(error: unknown): boolean {
  return error instanceof CloudError && ['stale_revision', 'share_not_found'].includes(error.code);
}

type Audience = Pick<CloudShare, 'audience' | 'membershipIds'>;

function readers({ membershipIds = [] }: Audience, members: readonly CloudMember[]): string {
  const names = membershipIds.map((id) => memberName(members, id)).filter((name) => name !== undefined);
  if (names.length === membershipIds.length) return listNames(names);
  return membershipIds.length === 1 ? '1 person' : `${membershipIds.length} people`;
}

/** Who can read the session, as a sentence. */
export function accessSentence(
  share: Audience | null,
  members: readonly CloudMember[],
  projectName: string,
  restricted = false,
): string {
  if (!share) return 'Only you can see this session.';
  if (restricted && share.audience === 'project')
    return `Only members of ${projectName} with access to this server can read this session.`;
  if (share.audience === 'project') return `Everyone in ${projectName} can read this session.`;
  if (!share.membershipIds?.length) return 'Nobody can read this session right now.';
  return `${readers(share, members)} can read this session.`;
}

/** Who can read it, in a few words. */
export function audienceLabel(share: Audience, members: readonly CloudMember[]): string {
  if (share.audience === 'project') return 'the whole project';
  const count = share.membershipIds?.length ?? 0;
  if (count === 0) return 'nobody right now';
  return count > 2 ? `${count} people` : readers(share, members);
}
