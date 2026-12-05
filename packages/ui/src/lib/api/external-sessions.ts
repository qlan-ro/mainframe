import { createExternalSessionsApi } from '@qlan-ro/mainframe-client-core/api/external-sessions';
import * as http from './http';
export type { ImportExternalSessionBody } from '@qlan-ro/mainframe-client-core/api/external-sessions';

export const { getExternalSessions, importExternalSession } = createExternalSessionsApi(http);
