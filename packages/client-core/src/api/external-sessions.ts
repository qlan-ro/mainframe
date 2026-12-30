/**
 * Daemon REST wrapper for external-session discovery and import.
 *
 * Both routes live under /api/projects/:projectId/external-sessions.
 * The daemon returns the standard {success, data} envelope; `request<T>`
 * unwraps it, so callers receive the typed payload directly.
 */
import type { Chat, ExternalSessionPage } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export interface ImportExternalSessionBody {
  sessionId: string;
  adapterId: string;
  /** The session's own name, kept as the chat's title. */
  name?: string;
  /** Without a name: the first prompt, to title the chat from. */
  title?: string;
  createdAt?: string;
  modifiedAt?: string;
  /** Where it ran: a linked worktree of the project there becomes the chat's. */
  cwd?: string;
  model?: string;
}

export function createExternalSessionsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  /** Body sent to POST /api/projects/:projectId/external-sessions/import. */

  /** List a page of importable external sessions (not yet imported). */
  const getExternalSessions = (
    port: number,
    projectId: string,
    opts?: { offset?: number; limit?: number },
  ): Promise<ExternalSessionPage> => {
    const offset = opts?.offset ?? 0;
    const limit = opts?.limit ?? 50;
    return http.request<ExternalSessionPage>(
      'GET',
      `${http.apiBase(port)}/api/projects/${projectId}/external-sessions?offset=${offset}&limit=${limit}`,
    );
  };

  /** Import a single external session into the daemon's chat store. */
  const importExternalSession = (port: number, projectId: string, body: ImportExternalSessionBody): Promise<Chat> =>
    http.request<Chat>('POST', `${http.apiBase(port)}/api/projects/${projectId}/external-sessions/import`, body);

  return { getExternalSessions, importExternalSession };
}
