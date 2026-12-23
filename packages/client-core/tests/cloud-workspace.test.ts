import { expect, it } from 'vitest';
import { createCloudWorkspaceApi } from '../src/api/cloud-workspace';

it('asks for the workspace only since what this device has', async () => {
  const paths: string[] = [];
  const api = createCloudWorkspaceApi(async ({ path }) => {
    paths.push(path);
    return { status: 200, body: { data: { unchanged: true, revision: 'r1', noticesCursor: 7 } } };
  });
  expect(await api.update()).toEqual({ unchanged: true, revision: 'r1', noticesCursor: 7 });
  await api.update({ since: 0 });
  await api.update({ revision: 'r/1', since: 7 });
  expect(paths).toEqual(['/v1/workspace', '/v1/workspace?since=0', '/v1/workspace?revision=r%2F1&since=7']);
});
