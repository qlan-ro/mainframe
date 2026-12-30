/**
 * A personal move link names its destination by the worker's own stable id
 * (`worker:<id>`), never by this desktop's pairing id, so every desktop finds
 * the same worker and a re-paired worker still matches.
 */
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createSessionMovesApi, type SessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { guardedStorage } from '@/lib/guarded-storage';
import { daemonTarget, peekRemoteDaemons } from '../daemon/use-daemon-registry';

const PREFIX = 'worker:';

/** Kept over a restart, so a worker that is offline still has its name. */
const useLabels = create<Record<string, string>>()(
  persist(() => ({}), { name: 'mf-worker-labels', storage: guardedStorage() }),
);

/** A worker that answered but has no stable id yet. */
class OutdatedWorker extends Error {}

export type PersonalWorker = { id: string; label: string };

export const isWorkerLink = (id: string) => id.startsWith(PREFIX);

/** The label this desktop last saw for a link, without asking any worker. */
export const useKnownLabel = (linkId: string): string | undefined => useLabels((labels) => labels[linkId]);

export const knownLabel = (linkId: string): string | undefined => useLabels.getState()[linkId];

export async function workerLink(moves: Pick<SessionMovesApi, 'identity'>, label: string): Promise<string> {
  const outdated = () => new OutdatedWorker(`Update ${label} to move sessions to it.`);
  const { id } = await moves.identity().catch((error: unknown) => {
    throw error instanceof ApiRequestError && (error.status === 404 || error.status === 405) ? outdated() : error;
  });
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) throw outdated();
  if (useLabels.getState()[PREFIX + id] !== label) useLabels.setState({ [PREFIX + id]: label });
  return PREFIX + id;
}

async function identify(worker: PersonalWorker, fetch: ClientFetch): Promise<string | undefined> {
  const target = await daemonTarget(worker.id);
  if (!target || (target.kind === 'remote' && !target.token)) return undefined;
  const http = createHttpClient({ getBaseUrl: () => target.baseUrl, getToken: () => target.token }, fetch);
  return workerLink(createSessionMovesApi(http, 0), worker.label);
}

function notFound(linkId: string, silent: string[]): Error {
  const known = useLabels.getState()[linkId];
  if (known && silent.includes(known))
    return new Error(`${known} is offline or unreachable. Open the session when it’s back.`);
  if (silent.length) return new Error(`${silent.join(' and ')} didn’t answer. If the session is there, open it later.`);
  return new Error('Pair the worker that holds this session with this Mac, then open it again.');
}

function firstMatch<T>(items: T[], test: (item: T) => Promise<boolean>): Promise<T | undefined> {
  return new Promise((resolve) => {
    let left = items.length;
    if (left === 0) resolve(undefined);
    for (const item of items) {
      void test(item).then((matched) => {
        if (matched) resolve(item);
        else if (--left === 0) resolve(undefined);
      });
    }
  });
}

/** This Mac or the paired worker that answers with exactly this link's id. */
export async function resolveWorker(linkId: string, fetchFor: (label: string) => ClientFetch): Promise<PersonalWorker> {
  const workers = [{ id: 'local', label: 'This Mac' }, ...peekRemoteDaemons().map(({ id, label }) => ({ id, label }))];
  const silent: string[] = [];
  const found = await firstMatch(workers, async (w) => {
    try {
      return (await identify(w, fetchFor(w.label))) === linkId;
    } catch (error) {
      if (!(error instanceof ApiRequestError || error instanceof OutdatedWorker)) silent.push(w.label);
      return false;
    }
  });
  if (!found) throw notFound(linkId, silent);
  return found;
}
