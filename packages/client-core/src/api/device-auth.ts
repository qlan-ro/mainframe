import type { ClientRequestInit, ClientResponse } from './http-port';
import { createHttpClient } from './http';

const AUTH_PATH = '/api/auth';

export function isDeviceAuthRequest(url: string, baseUrl: string): boolean {
  return url.startsWith(`${baseUrl}${AUTH_PATH}/`);
}

export function createDeviceAuthApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  const base = () => `${http.apiBase()}${AUTH_PATH}`;
  return {
    getAuthStatus: () => http.request<{ valid: boolean }>('GET', `${base()}/status`),
    registerPushToken: (deviceId: string, pushToken: string) =>
      http.requestEmpty('POST', `${base()}/register-push`, { deviceId, pushToken }),
    unregisterPushToken: () => http.requestEmpty('DELETE', `${base()}/register-push`),
  };
}

export function confirmDevicePairing(
  baseUrl: string,
  body: { pairingCode: string; deviceName: string; clientDeviceId: string },
  fetchPairing: (url: string, init: Omit<ClientRequestInit, 'signal'>) => Promise<ClientResponse>,
) {
  const http = createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => null }, (url, { method, headers, body }) =>
    fetchPairing(url, { method, headers, body }),
  );
  return http.request<{ token: string; deviceId: string }>(
    'POST',
    `${baseUrl.replace(/\/+$/, '')}${AUTH_PATH}/confirm`,
    body,
  );
}

export function fetchDaemonHealth<T>(baseUrl: string, fetchHealth: (url: string) => Promise<T>): Promise<T> {
  return fetchHealth(`${baseUrl.replace(/\/+$/, '')}/health`);
}
