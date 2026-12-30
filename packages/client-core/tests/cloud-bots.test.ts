import { expect, it } from 'vitest';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import { createCloudBotsApi, type NewSharedBot } from '../src/api/cloud-bots';

const wanted: NewSharedBot = {
  workerId: 'studio',
  name: ' Shared Designer ',
  instructions: 'Review contrast.',
  skills: ['accessibility'],
  adapterId: 'claude',
  model: null,
  requestId: 'create',
};

it('creates a bot from its definition and sends nothing else', async () => {
  const calls: CloudRequest[] = [];
  const api = createCloudBotsApi(async (request) => {
    calls.push(request);
    return { status: 404, body: { error: 'Choose another worker.', code: 'worker_not_found' } };
  }, 'north/wind');
  expect(() => api.create({ ...wanted, workerId: '/private' })).toThrow('Choose a project worker.');
  expect(() => api.create({ ...wanted, name: '/Users/james' })).toThrow('display name');
  const extra = { ...wanted, transcript: 'private' } as NewSharedBot;
  await expect(api.create(extra)).rejects.toEqual(new CloudError(404, 'worker_not_found', 'Choose another worker.'));
  expect(calls).toEqual([
    {
      path: '/v1/projects/north%2Fwind/shared-bots',
      method: 'POST',
      body: { ...wanted, name: 'Shared Designer' },
    },
  ]);
});

it('requests single-bot access and releases only the supplied ticket', async () => {
  const calls: CloudRequest[] = [];
  const access = { ticket: 'opaque', expiresAt: '2026-12-19T13:05:00Z', botId: 'b/1' };
  const api = createCloudBotsApi(async (request) => {
    calls.push(request);
    if (request.method === 'GET') return { status: 200, body: { data: [] } };
    return { status: 200, body: { data: request.path.endsWith('/release') ? null : access } };
  }, 'northwind');
  expect(await api.list()).toEqual([]);
  const issued = await api.access('b/1');
  expect(issued).toEqual(access);
  expect(await api.release('b/1', issued.ticket)).toBeNull();
  const base = '/v1/projects/northwind/shared-bots';
  expect(calls).toEqual([
    { path: base, method: 'GET' },
    { path: `${base}/b%2F1/access`, method: 'POST', body: {} },
    { path: `${base}/b%2F1/access/release`, method: 'POST', body: { ticket: 'opaque' } },
  ]);
  expect(() => api.access('..')).toThrow('Missing or invalid Cloud ID.');
});

it('edits every field against the revision the owner read, and removes against it', async () => {
  const calls: CloudRequest[] = [];
  const api = createCloudBotsApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: { revision: 3 } } };
  }, 'northwind');
  const edit = { revision: 2, name: ' Designer ', instructions: 'Check the logo.', model: null };
  await api.settings('b/1');
  await api.edit('b/1', { ...edit, audience: 'selected', membershipIds: ['m-2'] });
  await api.edit('b/1', { ...edit, audience: 'project' });
  await api.remove('b/1', 3);
  await api.removed();
  expect(() => api.edit('b/1', { ...edit, name: '/Users/james', audience: 'project' })).toThrow('display name');
  const path = '/v1/projects/northwind/shared-bots/b%2F1';
  const body = { ...edit, name: 'Designer' };
  expect(calls).toEqual([
    { path, method: 'GET' },
    { path, method: 'PUT', body: { ...body, audience: 'selected', membershipIds: ['m-2'] } },
    { path, method: 'PUT', body: { ...body, audience: 'project', membershipIds: [] } },
    { path: `${path}?revision=3`, method: 'DELETE' },
    { path: '/v1/projects/northwind/shared-bots?removed=true', method: 'GET' },
  ]);
});
