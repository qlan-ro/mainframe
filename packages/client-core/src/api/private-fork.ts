import type { Chat, PrivateForkInput } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createPrivateForkApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  return {
    fork: (port: number, projectId: string, input: PrivateForkInput) =>
      http.request<Chat>(
        'POST',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/private-forks`,
        input,
      ),
  };
}
