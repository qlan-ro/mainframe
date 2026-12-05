import type { CreateExternalMcpClient, CreatedExternalMcpClient, ExternalMcpClients } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createExternalMcpApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  function getExternalMcpClients(port: number): Promise<ExternalMcpClients> {
    return http.request('GET', `${http.apiBase(port)}/api/external-mcp/clients`);
  }

  function createExternalMcpClient(port: number, input: CreateExternalMcpClient): Promise<CreatedExternalMcpClient> {
    return http.request('POST', `${http.apiBase(port)}/api/external-mcp/clients`, input);
  }

  function revokeExternalMcpClient(port: number, id: string): Promise<void> {
    return http.requestEmpty('DELETE', `${http.apiBase(port)}/api/external-mcp/clients/${encodeURIComponent(id)}`);
  }

  return { getExternalMcpClients, createExternalMcpClient, revokeExternalMcpClient };
}
