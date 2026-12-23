/** Clones a project the active worker lacks, with that worker's own Git sign-in. */
import { useRef, useState } from 'react';
import type { CloneProgress, ProjectClone } from '@qlan-ro/mainframe-types';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import { createSessionMovesApi, type CloneStart } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { workerApi } from '../../projects/placement/worker-client';
import { follow, Stopped, useLifetime } from '../../session-moves/follow';

const POLL_MS = 1000;
export type CloneInput = Omit<CloneStart, 'cloneId'>;

/** The address of the origin's repository, where Mainframe knows how to write it. */
export async function originRepository(workerId: string, projectId: string): Promise<string | undefined> {
  const remotes = await (await workerApi(workerId)).remotes(projectId);
  const found = remotes.find(({ name }) => name === 'origin') ?? remotes[0];
  return found && `https://github.com/${found.owner}/${found.repo}.git`;
}

/** `~/` and the name Git would give the clone, else the project's. */
export function cloneFolder(url: string, name: string): string {
  const repository = url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
    .split(/[/:]/)
    .pop();
  const safe = (repository || name).replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^[-.]+|[-.]+$/g, '');
  return `~/${safe || 'project'}`;
}

/** The worker the clone started on, whichever one is active when its answer is read. */
function clonesOnActive() {
  const { id, baseUrl, token } = getActiveDaemon();
  const getToken = () => (getActiveDaemon().id === id ? getActiveDaemon().token : token);
  const send = (url: string, init?: object) => fetch(url, init as RequestInit);
  return createSessionMovesApi(createHttpClient({ getBaseUrl: () => baseUrl, getToken }, send), 0);
}

function projectOf(clone: ProjectClone): string {
  if (clone.status === 'done') return clone.projectId;
  if (clone.status === 'failed') throw new Error(clone.failure.message);
  throw new Stopped();
}

/** One clone at a time. It is cancelled when the person stops it or leaves the draft. */
export function useCloneHere(done: (projectId: string) => Promise<void>) {
  const life = useLifetime();
  const running = useRef<AbortController>(undefined);
  /** Outlives a lost answer, so trying again finds the clone already under way. */
  const last = useRef<CloneStart>(undefined);
  const [progress, setProgress] = useState<CloneProgress>();
  const [error, setError] = useState<string>();

  async function clone(input: CloneInput) {
    const known = last.current?.url === input.url && last.current.folder === input.folder;
    const start = known ? last.current! : { cloneId: crypto.randomUUID(), ...input };
    last.current = start;
    const stop = (running.current = new AbortController());
    const signal = AbortSignal.any([life.signal(), stop.signal]);
    const api = clonesOnActive();
    const cancel = () => void api.cancelClone(start.cloneId).catch(() => undefined);
    signal.addEventListener('abort', cancel, { once: true });
    setError(undefined);
    setProgress({ phase: 'connecting', percent: null });
    try {
      const read = () => api.cloneStatus(start.cloneId);
      const ended = await follow(
        await api.startClone(start),
        { read, running: (c) => c.status === 'running', every: POLL_MS, signal },
        (c) => c.status === 'running' && setProgress(c.progress),
      );
      last.current = undefined;
      signal.removeEventListener('abort', cancel);
      await done(projectOf(ended));
    } catch (e) {
      if (e instanceof ApiRequestError || e instanceof Stopped) last.current = undefined;
      if (!(e instanceof Stopped)) setError(e instanceof Error ? e.message : 'Couldn’t clone this repository.');
    } finally {
      setProgress(undefined);
    }
  }
  return { clone, progress, error, stop: () => running.current?.abort() };
}
