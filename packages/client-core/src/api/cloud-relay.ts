import { cloudRequester, type CloudTransport } from './cloud';
import type { CloudShareDetail } from './cloud-shares';

export type Peer = { userId: string; membershipId: string; publicKey: string };
export type Device = {
  identity(): Promise<{ publicKey: string; fingerprint: string }>;
  verify(inviter: Peer, fingerprint: string): Promise<void>;
};
type Grant = {
  ticket: string;
  connectionId: string;
  binding: {
    kind: 'share';
    projectId: string;
    resourceId: string;
    sourceId: string;
    revision: string;
    owner: Peer;
    viewer: Peer;
  };
};

function key(id: string) {
  if (!id || id === '.' || id === '..') throw new Error('Missing or invalid Cloud ID.');
  return encodeURIComponent(id);
}

export async function viewGrant(transport: CloudTransport, share: CloudShareDetail, publicKey: string) {
  const path = `/v1/projects/${key(share.projectId)}/shares/${key(share.id)}/relay`;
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
