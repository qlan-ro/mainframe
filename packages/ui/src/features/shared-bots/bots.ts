import { useEffect } from 'react';
import { create } from 'zustand';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { createCloudBotsApi, type SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import type { Account } from '../cloud/account';
import { followProject } from '../cloud/project-poll';
import { useSharedWork } from '../cloud/workspace';
import { accessLost } from './gateway';

export type BotList = {
  key: string;
  status: 'loading' | 'ready' | 'failed';
  bots: SharedBot[];
  /** Bots the owner removed, whose conversations this person can still read. */
  removed: SharedBot[];
};

const POLL = 15_000;
const EMPTY: SharedBot[] = [];
const useLists = create<Record<string, BotList>>(() => ({}));
const watchers = new Map<string, { count: number; refresh: () => Promise<void>; stop: () => void }>();

export function listKey(account: Account, project: CloudProject) {
  return JSON.stringify([account.profile.id, project.id, project.membershipId]);
}

function put(localId: string, list: BotList | undefined) {
  useLists.setState((all) => {
    const next = { ...all };
    if (list) next[localId] = list;
    else delete next[localId];
    return next;
  }, true);
}

function start(localId: string, key: string, account: Account, project: CloudProject) {
  const api = createCloudBotsApi(account.transport, project.id);
  let stopped = false;
  let loading: Promise<boolean> | undefined;
  const current = () => !stopped && !account.signal.aborted && useLists.getState()[localId]?.key === key;
  async function load() {
    try {
      const [bots, removed] = await Promise.all([api.list(), api.removed()]);
      const here = (list: SharedBot[]) => list.filter((b) => b.projectId === project.id);
      if (current()) put(localId, { key, status: 'ready', bots: here(bots), removed: here(removed) });
      return true;
    } catch (error) {
      if (!current()) return false;
      const prior = useLists.getState()[localId]!;
      const { bots, removed } = accessLost(error) ? { bots: [], removed: [] } : prior;
      put(localId, { key, status: 'failed', bots, removed });
      return false;
    }
  }
  const read = () => (loading ??= load().finally(() => (loading = undefined)));
  put(localId, { key, status: 'loading', bots: [], removed: [] });
  const loop = followProject({ projectId: project.id, signal: account.signal, everyMs: POLL, read });
  return {
    refresh: async () => void (await read()),
    stop() {
      stopped = true;
      loop.stop();
      if (useLists.getState()[localId]?.key === key) put(localId, undefined);
    },
  };
}

function watch(localId: string, key: string, account: Account, project: CloudProject) {
  const id = localId + '\n' + key;
  const known = watchers.get(id) ?? { count: 0, ...start(localId, key, account, project) };
  known.count++;
  watchers.set(id, known);
  return () => {
    if (--known.count > 0) return;
    watchers.delete(id);
    known.stop();
  };
}

export function refreshSharedBots(localId: string) {
  const key = useLists.getState()[localId]?.key;
  return key ? watchers.get(localId + '\n' + key)?.refresh() : undefined;
}

export function sharedBotList(localId: string, key: string) {
  const list = useLists.getState()[localId];
  return list?.key === key ? list : undefined;
}

export function useSharedBotList(localId: string) {
  const work = useSharedWork(localId);
  const account = work?.account;
  const project = work?.project;
  const key = account && project ? listKey(account, project) : undefined;
  const list = useLists((all) => all[localId]);
  useEffect(() => {
    if (!account || !project || !key) return;
    return watch(localId, key, account, project);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key covers the account and project fields read
  }, [localId, key]);
  const scope = account && project ? { account, project } : undefined;
  return { scope, list: key && list?.key === key ? list : undefined };
}

export function useSharedBots(localId: string): SharedBot[] {
  return useSharedBotList(localId).list?.bots ?? EMPTY;
}
