import { expect, it } from 'vitest';
import { CloudError, type CloudRequest } from '../src/api/cloud';
import { createCloudKnowledgeApi } from '../src/api/cloud-knowledge';

it('sends only the shared fields and surfaces a stale instruction edit', async () => {
  const requests: CloudRequest[] = [];
  const api = createCloudKnowledgeApi(async (request) => {
    requests.push(request);
    if (request.method === 'PUT') return { status: 409, body: { error: 'Reload', code: 'stale_revision' } };
    return { status: 200, body: { data: { entries: [] } } };
  }, 'north/wind');
  const save = { revision: 1, instructions: 'Be brief.', privatePreference: 'Use bullets.' };
  await expect(api.save(save)).rejects.toEqual(new CloudError(409, 'stale_revision', 'Reload'));
  await api.add({ text: 'Use navy.', requestId: 'r1', transcript: 'James: hi' } as never);
  await api.remove('e/1');
  const base = '/v1/projects/north%2Fwind/knowledge';
  expect(requests).toEqual([
    { path: `${base}/instructions`, method: 'PUT', body: { revision: 1, instructions: 'Be brief.' } },
    { path: `${base}/entries`, method: 'POST', body: { text: 'Use navy.', requestId: 'r1' } },
    { path: `${base}/entries/e%2F1`, method: 'DELETE' },
  ]);
  expect(() => api.remove('..')).toThrow('Missing or invalid Cloud ID.');
});
