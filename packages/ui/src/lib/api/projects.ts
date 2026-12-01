/**
 * Projects REST wrapper — lists the daemon's known projects.
 */
import type { DaemonTarget, Project } from '@qlan-ro/mainframe-types';
import { apiBase, authHeaders, readFromTarget, request, requestNoContent } from './http';
import { describeHttpFailure } from './http-failure';

const PROJECTS_PATH = '/api/projects';

export const getProjects = (port: number): Promise<Project[]> => request('GET', `${apiBase(port)}${PROJECTS_PATH}`);

export const getProjectsFrom = (target: DaemonTarget, signal: AbortSignal): Promise<Project[]> =>
  readFromTarget(target, PROJECTS_PATH, signal);

export const removeProject = (port: number, projectId: string): Promise<void> =>
  requestNoContent('DELETE', `${apiBase(port)}/api/projects/${encodeURIComponent(projectId)}`);

/**
 * Registers an existing directory as a project.
 *
 * Uses a raw fetch (not the shared `request` helper) because the daemon returns
 * 409 with a body for an already-registered path — a success case for us, not an
 * error. 200 → newly created; 409 → already registered (returns the existing row).
 */
export async function createProject(
  port: number,
  path: string,
  name?: string,
): Promise<{ project: Project; alreadyExists: boolean }> {
  const res = await fetch(`${apiBase(port)}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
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
