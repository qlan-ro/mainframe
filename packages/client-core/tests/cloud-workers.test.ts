import { expect, it } from 'vitest';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import { createCloudWorkersApi } from '../src/api/cloud-workers';

it('sends only worker metadata and scoped, revision-checked access changes', async () => {
  const calls: CloudRequest[] = [];
  const api = createCloudWorkersApi(async (request) => {
    calls.push(request);
    if (request.method === 'PUT') return { status: 409, body: { error: 'Refresh', code: 'stale_revision' } };
    return { status: 200, body: { data: { id: 's/1' } } };
  }, 'north/wind');
  const registration = { name: 'Studio', publicId: 'studio_01', projectWide: true, requestId: 'register' };
  const input = { ...registration, endpoint: 'private', path: 'local' };
  expect(() => api.register({ ...input, publicId: 'https://example.test' })).toThrow('public worker ID');
  expect(() => api.register({ ...input, name: '/private/work' })).toThrow('display name');
  const worker = await api.register(input);
  const edit = { requestId: 'grant', revision: 1, granted: true };
  await expect(api.setGrant(worker.id, { ...edit, membershipId: 'm/1' })).rejects.toEqual(
    new CloudError(409, 'stale_revision', 'Refresh'),
  );
  const retire = { requestId: 'retire', revision: 2 };
  await api.retire(worker.id, retire);
  const base = '/v1/projects/north%2Fwind/workers';
  expect(calls).toEqual([
    { path: base, method: 'POST', body: registration },
    { path: `${base}/s%2F1/grants/m%2F1`, method: 'PUT', body: edit },
    { path: `${base}/s%2F1/retire`, method: 'POST', body: retire },
  ]);
  expect(() => api.get('..')).toThrow('Missing or invalid Cloud ID.');
});

it('binds a branch to its worker and keeps private session fields off the wire', async () => {
  const requests: CloudRequest[] = [];
  const api = createCloudWorkersApi(async (request) => {
    requests.push(request);
    return { status: 200, body: { data: { id: 'share', workerId: 'w' } } };
  }, 'northwind');
  const branch = {
    sourceId: 'branch_8kf5Mavp9LWgkT-Hw4J_e',
    requestId: 'new',
    audience: 'selected' as const,
    membershipIds: ['m'],
  };
  const input = { ...branch, transcript: 'private' };
  for (const id of ['', undefined, null, '/private']) {
    expect(() => api.createShare(id as string, input)).toThrow('Choose a project worker.');
  }
  expect(() => api.createShare('w', { ...input, sourceId: '/private' })).toThrow('Use a branch ID');
  expect((await api.createShare('w', input)).workerId).toBe('w');
  expect(requests).toEqual([
    { path: '/v1/projects/northwind/shares', method: 'POST', body: { ...branch, workerId: 'w' } },
  ]);
});

it('requests its own workspace and releases only the supplied ticket in the body', async () => {
  const calls: CloudRequest[] = [];
  const access = { ticket: 'opaque', workspaceId: 'private', expiresAt: '2026-12-19T13:05:00Z' };
  const api = createCloudWorkersApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: request.path.endsWith('/release') ? null : access } };
  }, 'north/wind');

  const issued = await api.access('s/1');
  expect(issued).toEqual(access);
  expect(await api.release('s/1', issued.ticket)).toBeNull();
  const path = '/v1/projects/north%2Fwind/workers/s%2F1/access';
  expect(calls).toEqual([
    { path, method: 'POST', body: {} },
    { path: `${path}/release`, method: 'POST', body: { ticket: 'opaque' } },
  ]);

  calls.length = 0;
  await api.access('s/1', 'opaque');
  await api.release('s/1', 'opaque', true);
  expect(calls.map(({ body }) => body)).toEqual([{ renews: 'opaque' }, { ticket: 'opaque', renewed: true }]);
});
