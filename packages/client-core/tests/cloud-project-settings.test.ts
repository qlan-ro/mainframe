import { expect, it } from 'vitest';
import type { CloudRequest } from '../src/api/cloud';
import { createCloudProjectSettingsApi } from '../src/api/cloud-project-settings';

it('reads the project settings and saves them against the revision that was read', async () => {
  const calls: CloudRequest[] = [];
  const settings = { sharedBotVoice: false, revision: 0 };
  const api = createCloudProjectSettingsApi(async (request) => {
    calls.push(request);
    return { status: 200, body: { data: settings } };
  }, 'north/wind');
  expect(await api.read()).toEqual(settings);
  await api.save({ ...settings, sharedBotVoice: true });
  const path = '/v1/projects/north%2Fwind/settings';
  expect(calls).toEqual([
    { path, method: 'GET' },
    { path, method: 'PUT', body: { sharedBotVoice: true, revision: 0 } },
  ]);
});
