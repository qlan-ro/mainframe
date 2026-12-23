/**
 * ASSUMED CONTRACT (worker package C1): adding a missing project to one of the
 * owner's workers. Neither route exists yet.
 *
 *   GET  /api/projects/{project}/continuation-remote -> { url: string | null }
 *     The source's Git remote, never with a username or token in it.
 *   POST /api/projects/continuation-clone { url, name } -> Project
 *     Clones with the Git sign-in already on that worker. Cloning the same
 *     remote again returns the project that has it.
 */
import type { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { Project } from '@qlan-ro/mainframe-types';
import { apiBase, request } from '@/lib/api/http';

export async function projectRemote(localId: string): Promise<string | null> {
  const path = `/api/projects/${encodeURIComponent(localId)}/continuation-remote`;
  return (await request<{ url: string | null }>('GET', apiBase() + path)).url;
}

export function createCloneApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  return (input: { url: string; name: string }) =>
    http.request<Project>('POST', `${http.apiBase()}/api/projects/continuation-clone`, input);
}
