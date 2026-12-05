import { createSessionTranscriptsApi } from '@qlan-ro/mainframe-client-core/api/session-transcripts';
import * as http from './http';

export const { resolveSessionTranscripts } = createSessionTranscriptsApi(http);
