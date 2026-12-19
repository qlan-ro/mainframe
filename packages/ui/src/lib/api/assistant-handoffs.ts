import { createAssistantHandoffsApi } from '@qlan-ro/mainframe-client-core/api/assistant-handoffs';
import * as http from './http';

export const assistantHandoffs = createAssistantHandoffsApi(http);
