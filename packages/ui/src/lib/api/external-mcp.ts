import { createExternalMcpApi } from '@qlan-ro/mainframe-client-core/api/external-mcp';
import * as http from './http';

export const { getExternalMcpClients, createExternalMcpClient, revokeExternalMcpClient } = createExternalMcpApi(http);
