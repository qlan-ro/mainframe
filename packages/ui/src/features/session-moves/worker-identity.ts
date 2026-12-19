/**
 * A personal move link names its destination by the worker's own stable id
 * (`worker:<id>`), never by this desktop's pairing id, so every desktop finds
 * the same worker and a re-paired worker still matches.
 */
import { createHttpClient } from '@qlan-ro/mainframe-client-core/api/http';
import type { ClientFetch } from '@qlan-ro/mainframe-client-core/api/http-port';
import { createSessionMovesApi, type SessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { daemonTarget, peekRemoteDaemons } from '../daemon/use-daemon-registry';

const PREFIX = 'worker:';
const labels = new Map<string, string>();

export type PersonalWorker = { id: string; label: string };

export const isWorkerLink = (id: string) => id.startsWith(PREFIX);

/** The label this desktop last saw for a link, without asking any worker. */
export const knownLabel = (linkId: string) => labels.get(linkId);

export async function workerLink(moves: Pick<SessionMovesApi, 'identity'>, label: string): Promise<string> {
  const { id } = await moves.identity();
  if (typeof id !== 'string' || !/^[0-9a-f]{32}$/.test(id)) throw new Error(`Update ${label} to move sessions to it.`);
  labels.set(PREFIX + id, label);
  return PREFIX + id;
}

async function identify(worker: PersonalWorker, fetch: ClientFetch): Promise<string | undefined> {
  const target = await daemonTarget(worker.id);
  if (!target || (target.kind === 'remote' && !target.token)) return undefined;
  const http = createHttpClient({ getBaseUrl: () => target.baseUrl, getToken: () => target.token }, fetch);
  return workerLink(createSessionMovesApi(http, 0), worker.label);
}

function firstMatch<T>(items: T[], test: (item: T) => Promise<boolean>): Promise<T | undefined> {
  return new Promise((resolve) => {
    let left = items.length;
    if (left === 0) resolve(undefined);
    for (const item of items) {
      void test(item)
        .catch(() => false)
        .then((matched) => {
          if (matched) resolve(item);
          else if (--left === 0) resolve(undefined);
        });
    }
  });
}

/** This Mac or the paired worker that answers with exactly this link's id. */
export async function resolveWorker(linkId: string, fetchFor: (label: string) => ClientFetch): Promise<PersonalWorker> {
  const workers = [{ id: 'local', label: 'This Mac' }, ...peekRemoteDaemons().map(({ id, label }) => ({ id, label }))];
  const found = await firstMatch(workers, async (w) => (await identify(w, fetchFor(w.label))) === linkId);
  if (!found) throw new Error('Pair the worker that holds this continuation with this Mac, then open it again.');
  return found;
}
