import { createAgentsApi } from '@qlan-ro/mainframe-client-core/api/agents';
import * as http from './http';

export const { getAgents } = createAgentsApi(http, (init) => new URLSearchParams(init));
