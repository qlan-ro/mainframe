import { expect, it } from 'vitest';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import { createCloudBotsApi, type NewSharedBot } from '../src/api/cloud-bots';

const review: NewSharedBot = {
  workerId: 'studio',
  templateId: 't/1',
  templateRevision: 2,
  name: ' Shared Designer ',
  requestId: 'create',
  confirmed: true,
};

it('creates from a reviewed template revision and sends only bot metadata', async () => {
  const calls: CloudRequest[] = [];
  const api = createCloudBotsApi(async (request) => {
    calls.push(request);
    return { status: 409, body: { error: 'Review again', code: 'stale_revision' } };
  }, 'north/wind');
  const unreviewed = { ...review, confirmed: false } as unknown as NewSharedBot;
  expect(() => api.create(unreviewed)).toThrow('Review the template');
  expect(() => api.create({ ...review, workerId: '/private' })).toThrow('Choose a project worker.');
  expect(() => api.create({ ...review, templateRevision: 0 })).toThrow('Invalid template revision.');
  expect(() => api.create({ ...review, name: '/Users/james' })).toThrow('display name');
  const extra = { ...review, transcript: 'private', instructions: 'private' } as NewSharedBot;
  await expect(api.create(extra)).rejects.toEqual(new CloudError(409, 'stale_revision', 'Review again'));
  expect(calls).toEqual([
    {
      path: '/v1/projects/north%2Fwind/shared-bots',
      method: 'POST',
      body: {
        workerId: 'studio',
        templateId: 't/1',
        templateRevision: 2,
        name: 'Shared Designer',
        requestId: 'create',
      },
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
