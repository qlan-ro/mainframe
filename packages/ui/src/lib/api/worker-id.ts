import { createSessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { apiBase, request } from './http';

/** The id in the active worker's own database (`lib/daemon/worker-database.ts`). */
export const readWorkerId = async (port: number): Promise<string> =>
  (await createSessionMovesApi({ apiBase, request }, port).identity()).id;
