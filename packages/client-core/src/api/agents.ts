/**
 * Agents REST wrapper — lists an adapter's agents for a given project path.
 */
import type { AgentConfig } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export function createAgentsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  createQuery: CreateQuery,
) {
  const getAgents = (port: number, adapterId: string, projectPath: string): Promise<AgentConfig[]> => {
    const qs = createQuery({ projectPath });
    return http.request<AgentConfig[]>(
      'GET',
      `${http.apiBase(port)}/api/adapters/${encodeURIComponent(adapterId)}/agents?${qs}`,
    );
  };

  return { getAgents };
}
