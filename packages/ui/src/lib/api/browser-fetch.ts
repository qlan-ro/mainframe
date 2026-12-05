import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';

export const browserFetch: ClientFetch = (url, init) => fetch(url, init as RequestInit);
