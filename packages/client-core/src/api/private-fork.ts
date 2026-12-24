import type { Chat, PrivateForkInput, ReleasedForks } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export function createPrivateForkApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  return {
    fork: (port: number, projectId: string, input: PrivateForkInput) =>
      http.request<Chat>(
        'POST',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/private-forks`,
        input,
      ),
    /**
     * After this person lost access to the shared project: moves their private forks to "No project" on their
     * own worker, with folder and history. Safe to repeat; a later call returns only what it moved itself.
     */
    release: (port: number, projectId: string) =>
      http.request<ReleasedForks>(
        'POST',
        `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/private-forks/release`,
      ),
  };
}
