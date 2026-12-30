import { expect, it } from 'vitest';
import { createCloudApi, type CloudRequest } from '../src/api/cloud';
import { viewGrant } from '../src/api/cloud-relay';
import { createRelayDevice, relayRefusal, waitingRetryDelay } from '../src/api/cloud-relay-device';
import type { CloudShareDetail } from '../src/api/cloud-shares';

const bare = 'mainframe://invite#' + 'a'.repeat(43);
const secret = 'b'.repeat(43);
const inviter = { membershipId: 'owner', userId: 'user', publicKey: 'public' };
const invitee = { membershipId: 'reserved', userId: 'guest' };

function daemon() {
  const calls: { path: string; body: unknown }[] = [];
  const device = createRelayDevice(async (path, body) => {
    calls.push({ path, body });
    if (path === 'invitations') return { publicKey: 'public', secret, proof: 'inviter-proof' };
    if (path !== 'inviter') return null;
    if (JSON.stringify((body as { inviter: unknown }).inviter) !== JSON.stringify(inviter)) throw new Error('Refused');
    return { publicKey: 'guest-key', proof: 'guest-proof' };
  });
  return { calls, device };
}

function cloud(peer = inviter) {
  const requests: CloudRequest[] = [];
  const transport = async (request: CloudRequest) => {
    requests.push(request);
    const invitation = { id: 'i', projectId: 'north', link: bare, inviter: peer, invitee, proof: 'inviter-proof' };
    const listing = request.method === 'GET' && request.path.endsWith('/invitations');
    const data = request.path === '/v1/me' ? { id: 'user' } : { ...invitation, membershipId: 'owner' };
    return { status: 200, body: { data: listing ? [invitation] : data } };
  };
  return { requests, transport };
}

it('proves both sides of an invitation without sending the link secret to Cloud', async () => {
  const { calls, device } = daemon();
  const { requests, transport } = cloud();
  const api = createCloudApi(transport, device);
  const { link } = await api.invite('north');
  expect(link).toBe(bare + '.' + secret);
  await api.accept(link);
  expect(requests.map((r) => [r.method, r.path, r.body])).toEqual([
    ['GET', '/v1/me', undefined],
    ['GET', '/v1/projects/north', undefined],
    ['POST', '/v1/projects/north/invitations', { publicKey: 'public', proof: 'inviter-proof' }],
    ['POST', '/v1/invitations/preview', { link: bare }],
    ['POST', '/v1/invitations/accept', { link: bare, publicKey: 'guest-key', proof: 'guest-proof' }],
  ]);
  expect(JSON.stringify(requests)).not.toContain(secret);
  expect(calls).toEqual([
    { path: 'invitations', body: { projectId: 'north', inviter: { userId: 'user', membershipId: 'owner' } } },
    { path: 'inviter', body: { projectId: 'north', secret, proof: 'inviter-proof', inviter, invitee } },
  ]);
});

it.each(['userId', 'membershipId', 'publicKey'] as const)('never joins or invites with another %s', async (field) => {
  const { calls, device } = daemon();
  const { requests, transport } = cloud({ ...inviter, [field]: 'substituted' });
  const api = createCloudApi(transport, device);
  await expect(api.accept(`${bare}.${secret}`)).rejects.toThrow('Refused');
  await expect(api.accept(bare)).rejects.toThrow('complete');
  expect(requests.some((r) => r.path.endsWith('/accept'))).toBe(false);
  await expect(api.invite('north')).rejects.toThrow('different inviter');
  expect(calls.at(-1)).toEqual({ path: 'invitations/forget', body: { proof: 'inviter-proof' } });
});

it('drops the local secret before it withdraws an invitation', async () => {
  const { calls, device } = daemon();
  const { requests, transport } = cloud();
  await createCloudApi(transport, device).revoke('north', 'i');
  expect(calls).toEqual([{ path: 'invitations/forget', body: { proof: 'inviter-proof' } }]);
  expect(requests.at(-1)).toEqual({ method: 'DELETE', path: '/v1/projects/north/invitations/i' });
});

it('reads only known refusals and waits longer after each one', () => {
  const peer = { userId: 'u', membershipId: 'm', publicKey: 'k' };
  for (const reason of ['unverified', 'waiting-for-owner'])
    expect(relayRefusal({ success: false, error: 'text', reason, code: '1', peer })).toEqual({
      reason,
      code: '1',
      peer,
    });
  for (const body of [null, { error: 'text' }, { reason: 'other', code: '1', peer }])
    expect(relayRefusal(body)).toBeNull();
  expect([0, 1, 2, 3, 4, 50].map(waitingRetryDelay)).toEqual([5000, 10000, 20000, 40000, 60000, 60000]);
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

it('lists trusted devices and removes exactly one', async () => {
  const calls: unknown[] = [];
  const listed = [{ ...inviter, trustedAt: '2026-12-20T10:00:00Z' }];
  const device = createRelayDevice(async (path, body) => {
    calls.push([path, body]);
    return path === 'trusted' ? listed : { removed: true };
  });
  expect(await device.trusted()).toEqual(listed);
  expect(await device.distrust(listed[0]!)).toEqual({ removed: true });
  expect(calls).toEqual([
    ['trusted', undefined],
    ['distrust', inviter],
  ]);
});
