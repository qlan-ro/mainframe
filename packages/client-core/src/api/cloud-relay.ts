import { cloudRequester, type CloudTransport } from './cloud';
import type { CloudShareDetail } from './cloud-shares';
import { cloudId } from './cloud-path';

export type PeerIds = { userId: string; membershipId: string };
export type Peer = PeerIds & { publicKey: string };
type InvitationSecret = { projectId: string; secret: string; proof: string; inviter: Peer; invitee: PeerIds };
/** The local daemon. It holds the private key, the trusted keys and the invitation secrets. */
export type Device = {
  identity(): Promise<{ publicKey: string }>;
  /** Creates the link secret and the proof of the inviter's identity. */
  invite(input: { projectId: string; inviter: PeerIds }): Promise<{ publicKey: string; secret: string; proof: string }>;
  /** Trusts the inviter if the proof holds, and proves the invitee's identity in return. */
  accept(input: InvitationSecret): Promise<{ publicKey: string; proof: string }>;
  /** Drops the secret of a withdrawn invitation, named by the inviter's proof. */
  forget(proof: string): Promise<void>;
};
/** One use of one encrypted stream. Pass it unread to the worker that opens the stream. */
export type Grant = {
  ticket: string;
  connectionId: string;
  /** Opaque invitation proof of the other device. The local daemon checks it. */
  introduction?: string;
  binding: {
    kind: 'share' | 'handoff';
    projectId: string;
    resourceId: string;
    sourceId: string;
    revision: string;
    owner: Peer;
    viewer: Peer;
  };
};

export async function viewGrant(transport: CloudTransport, share: CloudShareDetail, publicKey: string) {
  const path = `/v1/projects/${cloudId(share.projectId)}/shares/${cloudId(share.id)}/relay`;
  const grant = await cloudRequester(transport)<Grant>(path, 'POST', { publicKey });
  const b = grant.binding;
  if (
    b.kind !== 'share' ||
    b.projectId !== share.projectId ||
    b.resourceId !== share.id ||
    b.sourceId !== share.sourceId ||
    b.revision !== String(share.revision) ||
    b.owner.membershipId !== share.ownerId ||
    b.viewer.membershipId !== share.viewerMembershipId ||
    b.viewer.publicKey !== publicKey
  )
    throw new Error('Access to this session changed.');
  return grant;
}
