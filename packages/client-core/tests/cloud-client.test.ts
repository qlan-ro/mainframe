import { expect, it } from 'vitest';
import { createCloudApi, CloudError, type CloudRequest } from '../src/api/cloud';

it('only promotes the local project identity and name, even when passed a full local project', async () => {
  const requests: CloudRequest[] = [];
  const api = createCloudApi(async (request) => {
    requests.push(request);
    return { status: 200, body: { data: { id: 'local', name: 'Northwind', membershipId: 'm1', role: 'owner' } } };
  });
  const project = { id: 'local', name: 'Northwind', path: '/private/studio', instructions: 'private' };
  expect((await api.promote(project)).membershipId).toBe('m1');
  expect(requests).toEqual([{ path: '/v1/projects', method: 'POST', body: { id: 'local', name: 'Northwind' } }]);
});

it('preserves conflicts and explicit unassignment without resubmitting an edit', async () => {
  const requests: CloudRequest[] = [];
  const api = createCloudApi(async (request) => {
    requests.push(request);
    return { status: 409, body: { error: 'Changed', code: 'stale_revision' } };
  });
  const update = api.updateIssue('north', 'issue-1', { revision: 2, assigneeId: null });
  await expect(update).rejects.toBeInstanceOf(CloudError);
  await expect(update).rejects.toMatchObject({ status: 409, code: 'stale_revision' });
  expect(requests).toEqual([
    { method: 'PATCH', path: '/v1/projects/north/issues/issue-1', body: { revision: 2, assigneeId: null } },
  ]);
});
