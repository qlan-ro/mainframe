import type { CreateQuery } from '@qlan-ro/mainframe-client-core/api/http-port';

export const browserQuery: CreateQuery = (init) => new URLSearchParams(init);
