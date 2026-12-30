import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import type { Server } from '../store/servers';
import { getToken, normalizeUrl } from './auth';

function timedFetch(waitMs: number): ClientFetch {
  return async (url, init) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), waitMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal, credentials: 'omit' });
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Talks to one paired worker, whichever the app is connected to. */
export async function workerClient({ id, host }: Server, waitMs: number) {
  const token = await getToken(id);
  if (!token) throw new Error('Pair this worker again.');
  const baseUrl = normalizeUrl(host).replace(/\/+$/, '');
  const request = timedFetch(waitMs);
  return {
    token,
    request,
    http: createHttpClient({ getBaseUrl: () => baseUrl, getToken: () => token }, request),
  };
}
