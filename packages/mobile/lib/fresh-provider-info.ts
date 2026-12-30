import { create } from 'zustand';
import { QUOTA_PROVIDERS } from '@qlan-ro/mainframe-client-core/side-band/quota';
import { applyProviderCliStatus, useCliUpdateStore } from '../store/cli-update';
import { applyProviderQuota, useQuotaStore } from '../store/quota';
import { getActiveServerEpoch } from '../store/servers';
import { checkProviderCli, refreshProviderQuota } from './api';
import { isProviderStale } from './quota-format';

const MINUTE = 60_000;
const CLI_FRESH_MS = 60 * MINUTE;
/** A provider that has nothing to say, or didn't answer, is asked again no sooner. */
const ASK_AGAIN_MS = 12 * MINUTE;

interface Freshness {
  /** What is being asked now: a provider's usage by its id, its program by `cliKey`. */
  busy: ReadonlySet<string>;
  /** What didn't answer the last time it was asked. */
  failed: ReadonlySet<string>;
}

const NOTHING: Freshness = { busy: new Set(), failed: new Set() };
export const useFreshness = create<Freshness>(() => NOTHING);
const askedAt = new Map<string, number>();
export const cliKey = (adapterId: string) => `cli:${adapterId}`;

function mark(list: keyof Freshness, key: string, on: boolean) {
  useFreshness.setState((state) => {
    const next = new Set(state[list]);
    if (on) next.add(key);
    else next.delete(key);
    return { [list]: next };
  });
}

/** The answer of a worker that is no longer in use is dropped. */
async function ask<T>(key: string, now: number, read: () => Promise<T>, apply: (answer: T) => void): Promise<void> {
  const epoch = getActiveServerEpoch();
  const current = () => epoch === getActiveServerEpoch();
  askedAt.set(key, now);
  mark('busy', key, true);
  try {
    const answer = await read();
    if (!current()) return;
    apply(answer);
    mark('failed', key, false);
  } catch (error) {
    console.warn(`[settings] ${key} could not be read again:`, error);
    if (current()) mark('failed', key, true);
  } finally {
    if (current()) mark('busy', key, false);
  }
}

/** Gets again what is old in the usage and the programs of the worker in use. The last answers stay meanwhile. */
export async function freshenProviderInfo(now = Date.now()): Promise<void> {
  const rested = (key: string) => now - (askedAt.get(key) ?? -Infinity) >= ASK_AGAIN_MS;
  const programs = Object.values(useCliUpdateStore.getState().byId).filter(
    ({ adapterId, checkedAt = 0, update }) =>
      update?.state !== 'running' && now - checkedAt >= CLI_FRESH_MS && rested(cliKey(adapterId)),
  );
  const checks = programs.map(({ adapterId }) =>
    ask(cliKey(adapterId), now, () => checkProviderCli(adapterId), applyProviderCliStatus),
  );
  const quotas = useQuotaStore.getState().byId;
  // With none known, the worker hasn't been read yet or reports no plan.
  const due = Object.keys(quotas).length
    ? QUOTA_PROVIDERS.filter(({ id }) => {
        const quota = quotas[id];
        return (!quota || isProviderStale(quota, now)) && rested(id);
      })
    : [];
  const reads = due.map(({ id }) =>
    ask(
      id,
      now,
      () => refreshProviderQuota(id),
      (quota) => {
        if (quota) applyProviderQuota(id, quota);
      },
    ),
  );
  await Promise.all([...checks, ...reads]);
}

export function resetFreshness(): void {
  askedAt.clear();
  useFreshness.setState(NOTHING);
}
