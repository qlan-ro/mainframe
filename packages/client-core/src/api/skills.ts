/**
 * Skills REST wrapper — lists an adapter's skills for a given project path.
 */
import type { Skill } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';
import type { CreateQuery } from './http-port';

export function createSkillsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>,
  createQuery: CreateQuery,
) {
  const getSkills = (port: number, adapterId: string, projectPath: string): Promise<Skill[]> => {
    const qs = createQuery({ projectPath });
    return http.request<Skill[]>(
      'GET',
      `${http.apiBase(port)}/api/adapters/${encodeURIComponent(adapterId)}/skills?${qs}`,
    );
  };

  return { getSkills };
}
