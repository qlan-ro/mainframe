/**
 * A personal move link names its destination by the worker's own stable id
 * (`worker:<id>`), never by this desktop's pairing id, so every desktop finds
 * the same worker and a re-paired worker still matches.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ApiRequestError, createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createSessionMovesApi, type SessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { daemonTarget, peekRemoteDaemons } from '../daemon/use-daemon-registry';

const PREFIX = 'worker:';

export type PersonalWorker = { id: string; label: string };

/** Each worker that ever answered here, by its link, so a moved chat can name it while it is off. */
const useSeen = create<Record<string, PersonalWorker>>()(persist(() => ({}), { name: 'mf-worker-names' }));

function remember(linkId: string, { id, label }: PersonalWorker) {
  const known = useSeen.getState()[linkId];
  if (known?.id !== id || known.label !== label) useSeen.setState({ [linkId]: { id, label } });
}

export const isWorkerLink = (id: string) => id.startsWith(PREFIX);

export const knownLabel = (linkId: string): string | undefined => useSeen.getState()[linkId]?.label;

/** The label this desktop last saw for a link, without asking any worker. */
export const useKnownLabel = (linkId: string): string | undefined => useSeen((seen) => seen[linkId]?.label);

export async function workerLink(moves: Pick<SessionMovesApi, 'identity'>, worker: PersonalWorker): Promise<string> {
  const { id } = await moves.identity();
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id))
    throw new Error(`Update ${worker.label} to move sessions to it.`);
  remember(PREFIX + id, worker);
  return PREFIX + id;
}

async function identify(worker: PersonalWorker, fetch: ClientFetch): Promise<string | undefined> {
  const target = await daemonTarget(worker.id);
  if (!target || (target.kind === 'remote' && !target.token)) return undefined;
  const http = createHttpClient({ getBaseUrl: () => target.baseUrl, getToken: () => target.token }, fetch);
  return workerLink(createSessionMovesApi(http, 0), worker);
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
  const silent = new Set<string>();
  const found = await firstMatch(workers, async (w) => {
    try {
      return (await identify(w, fetchFor(w.label))) === linkId;
    } catch (error) {
      if (!(error instanceof ApiRequestError)) silent.add(w.id);
      return false;
    }
  });
  if (found) return found;
  const seen = useSeen.getState()[linkId];
  if (seen && silent.has(seen.id)) throw new Error(`${seen.label} is offline. Open the chat when it’s back.`);
  throw new Error('Pair the worker that holds this chat with this Mac, then open it again.');
}
