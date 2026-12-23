/** Adds a project a worker lacks by cloning its Git remote there, with that worker's own Git sign-in. */
import { useRef, useState } from 'react';
import type { CloneProgress, Project, ProjectClone } from '@qlan-ro/mainframe-types';
import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { CloneStart, SessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { follow } from './follow';

const POLL_MS = 1000;

export type CloneApi = Pick<SessionMovesApi, 'startClone' | 'cloneStatus' | 'cancelClone'>;
export type CloneJob = Omit<CloneStart, 'cloneId'>;

const lastPart = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? '';
const HIDDEN = /\/\.[^/]/;

/** The folder name a clone gets: the project's own folder, else its name made safe for a path. */
export function repositoryFolder(name: string, path = ''): string {
  const own = HIDDEN.test(path) ? '' : lastPart(path);
  const safe = (own || name).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '');
  return safe || 'project';
}

/** Beside a project the worker already has, else in its home folder, and never a folder in use. */
export function defaultCloneFolder(projects: readonly Pick<Project, 'path'>[], folder: string): string {
  const paths = projects.map(({ path }) => path.replace(/\/+$/, ''));
  const beside = paths.find((path) => path.lastIndexOf('/') > 0 && !HIDDEN.test(path));
  const parent = beside ? beside.slice(0, beside.lastIndexOf('/')) : '~';
  let found = `${parent}/${folder}`;
  for (let n = 2; paths.includes(found); n++) found = `${parent}/${folder}-${n}`;
  return found;
}

function projectOf(clone: ProjectClone): string {
  if (clone.status === 'done') return clone.projectId;
  if (clone.status === 'failed') throw new Error(clone.failure.message);
  throw new Error('The clone was cancelled. Try again.');
}

/** Clones one project at a time, and cancels the clone when its signal ends. */
export function useClone() {
  const [progress, setProgress] = useState<CloneProgress>();
  const ids = useRef(new Map<string, string>());

  async function clone(api: CloneApi, job: CloneJob, signal: AbortSignal): Promise<string> {
    const key = JSON.stringify([job.url, job.folder]);
    const cloneId = ids.current.get(key) ?? crypto.randomUUID();
    ids.current.set(key, cloneId);
    const cancel = () => void api.cancelClone(cloneId).catch(() => undefined);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const settled = await follow(
        await api.startClone({ cloneId, ...job }),
        {
          read: () => api.cloneStatus(cloneId),
          running: (found) => found.status === 'running',
          every: POLL_MS,
          signal,
        },
        (found) => setProgress(found.status === 'running' ? found.progress : undefined),
      );
      signal.removeEventListener('abort', cancel);
      if (settled.status !== 'done') ids.current.delete(key);
      return projectOf(settled);
    } catch (error) {
      // Only a lost answer leaves a clone that this ID can still find.
      if (error instanceof ApiRequestError) ids.current.delete(key);
      throw error;
    } finally {
      setProgress(undefined);
    }
  }
  return { clone, progress };
}
