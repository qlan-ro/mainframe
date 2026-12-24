import { expect, it } from 'vitest';
import type { CloudRequest } from '../src/api/cloud';
import { createCloudArtifactsApi } from '../src/api/cloud-artifacts';

it('resolves and reopens a comment on its own version', async () => {
  const calls: CloudRequest[] = [];
  const api = createCloudArtifactsApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: {} } };
  }, 'north');
  await api.resolve({ artifactId: 'a', version: 2 }, 'c');
  await api.reopen({ artifactId: 'a', version: 2 }, 'c');
  const comment = '/v1/projects/north/artifacts/a/versions/2/comments/c';
  expect(calls).toEqual([
    { method: 'POST', path: comment + '/resolve' },
    { method: 'POST', path: comment + '/reopen' },
  ]);
});
