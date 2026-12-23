import { expect, it } from 'vitest';
import { createCloudApi, type CloudRequest } from '../src/api/cloud';
import { viewGrant } from '../src/api/cloud-relay';
import type { CloudShareDetail } from '../src/api/cloud-shares';

const bare = 'mainframe://invite#' + 'a'.repeat(43);
const fingerprint = 'b'.repeat(43);
const inviter = { membershipId: 'owner', userId: 'user', publicKey: 'public' };
const device = {
  async identity() {
    return { publicKey: inviter.publicKey, fingerprint };
  },
  async verify(peer: typeof inviter, expected: string) {
    if (peer.publicKey !== inviter.publicKey || expected !== fingerprint) throw new Error('Key changed');
  },
};

it('keeps the fingerprint local and never accepts a substituted inviter key', async () => {
  const requests: CloudRequest[] = [];
  let key = inviter.publicKey;
  const api = createCloudApi(async (request) => {
    requests.push(request);
    return { status: 200, body: { data: { link: bare, inviter: { ...inviter, publicKey: key } } } };
  }, device);
  const { link } = await api.invite('north');
  expect(link).toBe(bare + '.' + fingerprint);
  await api.previewInvitation(link);
  key = 'replacement';
  await expect(api.accept(link)).rejects.toThrow('Key changed');
  await expect(api.accept(bare)).rejects.toThrow('complete');
  expect(requests.some((r) => r.path.endsWith('/accept'))).toBe(false);
  key = inviter.publicKey;
  await api.accept(link);
  await api.decline(link);
  expect(requests[0]?.body).toEqual({ publicKey: 'public' });
  expect(requests.slice(1).map((r) => r.path)).toEqual(
    ['preview', 'preview', 'preview', 'accept', 'decline'].map((action) => '/v1/invitations/' + action),
  );
  for (const r of requests.slice(1)) expect(r.body).toEqual({ link: bare });
  expect(JSON.stringify(requests)).not.toContain(fingerprint);
});

it('requests a grant with only the device key and rejects another revision', async () => {
  const share: CloudShareDetail = {
    projectId: 'a/b',
    id: 's',
    sourceId: 'src',
    ownerId: 'owner',
    viewerMembershipId: 'v',
    revision: 2,
    audience: 'project',
    createdAt: 'now',
  };
  const binding = {
    kind: 'share',
    projectId: 'a/b',
    resourceId: 's',
    sourceId: 'src',
    owner: inviter,
    viewer: { membershipId: 'v', publicKey: 'local' },
    revision: '1',
  };
  const transport = async (req: CloudRequest) => {
    expect(req).toEqual({ method: 'POST', path: '/v1/projects/a%2Fb/shares/s/relay', body: { publicKey: 'local' } });
    return { status: 200, body: { data: { binding, ticket: 'one-use' } } };
  };
  await expect(viewGrant(transport, share, 'local')).rejects.toThrow('changed');
  binding.revision = '2';
  expect((await viewGrant(transport, share, 'local')).ticket).toBe('one-use');
});
