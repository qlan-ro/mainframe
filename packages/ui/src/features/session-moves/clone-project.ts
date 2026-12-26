/** Adds a project a worker lacks by cloning its Git remote there, with that worker's own Git sign-in. */
import { useRef, useState } from 'react';
import type { CloneProgress, Project, ProjectClone } from '@qlan-ro/mainframe-types';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import {
  createSessionMovesApi,
  type CloneStart,
  type MoveRemote,
  type SessionMovesApi,
} from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerApi } from '../projects/placement/worker-client';
import { follow, Stopped, useLifetime } from './follow';
import { sourceMoves } from './status';

const POLL_MS = 1000;

export type CloneApi = Pick<SessionMovesApi, 'startClone' | 'cloneStatus' | 'cancelClone'>;
export type CloneJob = Omit<CloneStart, 'cloneId'>;

/** Where a project can be cloned from: that of a chat on the active worker, or a project on any worker. */
export async function projectRemote(
  of: { chatId: string } | { workerId: string; projectId: string },
): Promise<MoveRemote> {
  if ('chatId' in of) return sourceMoves().remote(of.chatId);
  return (await workerApi(of.workerId)).cloneSource(of.projectId);
}

const STEPS: Record<CloneProgress['phase'], string> = {
  connecting: 'Connecting to the repository…',
  receiving: 'Receiving files…',
  resolving: 'Unpacking the repository…',
  checkingOut: 'Writing the files…',
};

export function cloneStep({ phase, percent }: CloneProgress): string {
  return STEPS[phase] + (percent === null ? '' : ` ${Math.round(percent)}%`);
}

const HIDDEN = /\/\.[^/]/;

/** The folder name a clone gets: that of the project's own folder or repository address, else its name made safe. */
export function repositoryFolder(name: string, source = ''): string {
  const trimmed = source
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '');
  const own = HIDDEN.test(trimmed) ? '' : trimmed.split(/[/:]/).pop();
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
    setProgress({ phase: 'connecting', percent: null });
    try {
      const read = () => api.cloneStatus(cloneId);
      const settled = await follow(
        await api.startClone({ cloneId, ...job }),
        { read, running: (found) => found.status === 'running', every: POLL_MS, signal },
        (found) => found.status === 'running' && setProgress(found.progress),
      );
      signal.removeEventListener('abort', cancel);
      if (settled.status !== 'done') ids.current.delete(key);
      return projectOf(settled);
    } catch (error) {
      // Only a lost answer leaves a clone that this ID can still find.
      if (error instanceof ApiRequestError || error instanceof Stopped) ids.current.delete(key);
      throw error;
    } finally {
      setProgress(undefined);
    }
  }
  return { clone, progress };
}

/** The worker the clone started on, whichever one is active when its answer is read. */
function clonesOnActive(): CloneApi {
  const { id, baseUrl, token } = getActiveDaemon();
  const getToken = () => (getActiveDaemon().id === id ? getActiveDaemon().token : token);
  const send = (url: string, init?: object) => fetch(url, init as RequestInit);
  return createSessionMovesApi(createHttpClient({ getBaseUrl: () => baseUrl, getToken }, send), 0);
}

/** Clones on the active worker until the person stops it or leaves, then hands the project to `done`. */
export function useCloneHere(done: (projectId: string) => Promise<void>) {
  const life = useLifetime();
  const running = useRef<AbortController>(undefined);
  const { clone, progress } = useClone();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function start(job: CloneJob) {
    const stop = (running.current = new AbortController());
    setError(undefined);
    setBusy(true);
    try {
      await done(await clone(clonesOnActive(), job, AbortSignal.any([life.signal(), stop.signal])));
    } catch (e) {
      if (!(e instanceof Stopped)) setError(e instanceof Error ? e.message : 'Couldn’t clone this repository.');
    } finally {
      setBusy(false);
    }
  }
  return { start, busy, progress, error, stop: () => running.current?.abort() };
}
