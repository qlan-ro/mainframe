/**
 * Projects REST wrapper: the daemon's projects and a named project's folder links.
 */
import type { Project } from '@qlan-ro/mainframe-types';

import { describeHttpFailure } from './http-failure';
import type { createHttpClient } from './http';
import type { ClientFetch } from './http-port';

/** Whether the person pinned or hid a project. What isn't given stays. */
export type ProjectPlace = { pinned?: boolean; hidden?: boolean };

type CloudLink = { cloudProjectId: string | null };

export function createProjectsApi(
  http: Pick<
    ReturnType<typeof createHttpClient>,
    'apiBase' | 'authHeaders' | 'request' | 'requestEmpty' | 'requestNoContent'
  >,
  fetchRaw: ClientFetch,
) {
  const getProjects = (port: number): Promise<Project[]> =>
    http.request<Project[]>('GET', `${http.apiBase(port)}/api/projects`);

  const removeProject = (port: number, projectId: string): Promise<void> =>
    http.requestNoContent('DELETE', `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}`);

  /**
   * Registers an existing directory as a project.
   *
   * Uses a raw fetch (not the shared `request` helper) because the daemon returns
   * 409 with a body for an already-registered path — a success case for us, not an
   * error. 200 → newly created; 409 → already registered (returns the existing row).
   */
  async function createProject(
    port: number,
    path: string,
    name?: string,
  ): Promise<{ project: Project; alreadyExists: boolean }> {
    const res = await fetchRaw(`${http.apiBase(port)}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...http.authHeaders() },
      body: JSON.stringify(name !== undefined ? { path, name } : { path }),
    });

    if (res.status === 409) {
      const body = (await res.json()) as { data: Project };
      return { project: body.data, alreadyExists: true };
    }
    if (!res.ok) {
      let message = describeHttpFailure(res.status);
      try {
        const body = (await res.json()) as { error?: string };
        if (typeof body.error === 'string') message = body.error;
      } catch {
        /* expected: body may not be JSON */
      }
      throw new Error(message);
    }
    const body = (await res.json()) as { data: Project };
    return { project: body.data, alreadyExists: false };
  }

  /** Creates a project from a name; `folders` are absolute directories linked in order. */
  const createNamedProject = (port: number, name: string, folders?: string[], requestId?: string): Promise<Project> =>
    http.request<Project>('POST', `${http.apiBase(port)}/api/projects/named`, { name, folders, requestId });

  const foldersUrl = (port: number, projectId: string) =>
    `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/folders`;

  const getProjectFolders = (port: number, projectId: string): Promise<string[]> =>
    http.request<string[]>('GET', foldersUrl(port, projectId));

  /** Replaces the links and returns them as saved. Linked folders are never modified on disk. */
  const setProjectFolders = (
    port: number,
    projectId: string,
    folders: string[],
    expectedFolders: string[],
  ): Promise<string[]> => http.request<string[]>('PUT', foldersUrl(port, projectId), { folders, expectedFolders });

  const linkUrl = (port: number, projectId: string) =>
    `${http.apiBase(port)}/api/projects/${encodeURIComponent(projectId)}/cloud-link`;

  /** The shared project this one is a copy of, as a desktop last told the worker. */
  const getCloudLink = (port: number, projectId: string): Promise<CloudLink> =>
    http.request<CloudLink>('GET', linkUrl(port, projectId));

  const setCloudLink = (port: number, projectId: string, cloudProjectId: string): Promise<CloudLink> =>
    http.request<CloudLink>('PUT', linkUrl(port, projectId), { cloudProjectId });

  return {
    getProjects,
    renameProject: (port: number, id: string, name: string) =>
      http.request<null>('PUT', `${http.apiBase(port)}/api/projects/${encodeURIComponent(id)}/name`, { name }),
    setProjectPlace: (port: number, id: string, place: ProjectPlace) =>
      http.requestEmpty('PUT', `${http.apiBase(port)}/api/projects/${encodeURIComponent(id)}/place`, place),
    removeProject,
    createProject,
    createNamedProject,
    getProjectFolders,
    setProjectFolders,
    getCloudLink,
    setCloudLink,
  };
}
