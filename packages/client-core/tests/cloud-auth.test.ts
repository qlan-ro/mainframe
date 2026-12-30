import { expect, it } from 'vitest';
import { createCloudAuthApi } from '../src/api/cloud-auth';
import type { CloudRequest } from '../src/api/cloud';

it('sends device and refresh credentials only in the intended request bodies', async () => {
  const calls: CloudRequest[] = [];
  const auth = createCloudAuthApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: {} } };
  });
  await auth.start();
  await auth.poll('device');
  await auth.refresh('refresh');
  await auth.signOut();
  await auth.signOutEverywhere();
  expect(calls).toEqual([
    { method: 'POST', path: '/v1/auth/device' },
    { method: 'POST', path: '/v1/auth/token', body: { deviceCode: 'device' } },
    { method: 'POST', path: '/v1/auth/refresh', body: { refreshToken: 'refresh' } },
    { method: 'POST', path: '/v1/auth/sign-out' },
    { method: 'POST', path: '/v1/auth/sign-out-everywhere' },
  ]);
});
