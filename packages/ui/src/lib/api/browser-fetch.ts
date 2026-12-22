import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { consumeBootFetch } from '../daemon/boot-preflight';

export const browserFetch: ClientFetch = (url, init) => {
  const preflight = consumeBootFetch(url, init as RequestInit | undefined);
  if (preflight) return preflight.catch(() => fetch(url, init as RequestInit));
  return fetch(url, init as RequestInit);
};
