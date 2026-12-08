import { expect, it } from 'vitest';
import { isDeviceAuthRequest } from '../../src/api/device-auth';

it('matches only the configured daemon auth prefix', () => {
  const base = 'https://daemon.test/proxy';
  expect(isDeviceAuthRequest(`${base}/api/auth/status`, base)).toBe(true);
  expect(isDeviceAuthRequest('https://daemon.test/api/auth/status', base)).toBe(false);
  expect(isDeviceAuthRequest(`${base}/api/authentication/status`, base)).toBe(false);
});
