import { isDeviceAuthRequest } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { getActiveDaemonTarget, getToken } from './auth';
import { daemonClient } from './daemon-client';
import { useServersStore } from '../store/servers';

export async function withDaemon<T>(
  request: (http: ReturnType<typeof createHttpClient>, fetchChecked: ClientFetch) => Promise<T>,
  assertActiveServer?: () => void,
): Promise<T> {
  const { serverId, baseUrl, token } = await getActiveDaemonTarget();
  function assertTarget() {
    assertActiveServer?.();
    if (serverId !== useServersStore.getState().activeId) throw new Error('Active server changed');
  }
  const fetchChecked: ClientFetch = async (url, init) => {
    assertTarget();
    const response = await fetch(url, { ...init, signal: init.signal as AbortSignal | undefined });
    assertTarget();
    if (response.status === 401 && token && !isDeviceAuthRequest(url, baseUrl)) {
      const currentToken = serverId ? await getToken(serverId) : null;
      assertTarget();
      if (token === currentToken) daemonClient.markAuthRejected();
    }
    return response;
  };
  const value = await request(
    createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => token }, fetchChecked),
    fetchChecked,
  );
  assertTarget();
  return value;
}
