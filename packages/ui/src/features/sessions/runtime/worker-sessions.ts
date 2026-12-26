/**
 * The session list of each of this person's workers, as last read. The active
 * worker's own list is copied here while it is on screen, so its sessions stay
 * in the sidebar after a switch. Kept on this device: titles, names and ids,
 * never a token or a transcript.
 */
import { create } from 'zustand';
import type { Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { NO_PROJECT } from '../../projects/no-project';
import type { SessionRef } from '../navigation-turn';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sameData } from '../view-model/same-data';

const KEY = 'mf:worker-sessions';
const VERSION = 1;
const KEPT = 100;
const SAVE_MS = 2000;

export type WorkerBot = Pick<ProjectBot, 'name' | 'coordinator'>;

export interface WorkerList {
  /** What the sidebar lists, without archived, delegated and automation chats. Each `id` is the worker's own. */
  items: SessionItem[];
  projects: Project[];
  /** The bot behind a chat, by chat id. */
  bots: Record<string, WorkerBot>;
  unread: string[];
}
export interface WorkerEntry extends WorkerList {
  /** The worker answered the last time it was asked. */
  online: boolean;
}

type Entries = Readonly<Record<string, WorkerEntry>>;

const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object';
const isList = (v: unknown): v is WorkerList =>
  isRecord(v) && [v.items, v.projects, v.unread].every(Array.isArray) && isRecord(v.bots);

function readSaved(): Entries {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!isRecord(saved) || saved.version !== VERSION || !isRecord(saved.workers)) return {};
    return Object.fromEntries(
      Object.entries(saved.workers).flatMap(([id, list]) => (isList(list) ? [[id, { ...list, online: false }]] : [])),
    );
  } catch {
    return {};
  }
}

export const useWorkerSessions = create<{ workers: Entries }>(() => ({ workers: readSaved() }));

/** The worker didn't answer the last time it was asked. One that was never asked isn't offline. */
export const useWorkerOffline = (workerId: string): boolean =>
  useWorkerSessions((s) => s.workers[workerId]?.online === false);

function lean(item: SessionItem): SessionItem {
  const {
    agentOutbox: _held,
    lastAnswer: _preview,
    waitingText: _request,
    failureReason: _failure,
    ...custom
  } = item.custom;
  return { ...item, custom };
}

function save(): void {
  const workers = Object.fromEntries(
    Object.entries(useWorkerSessions.getState().workers).map(([id, { online: _online, ...list }]) => {
      const latest = [...list.items].sort((a, b) => b.custom.updatedAt - a.custom.updatedAt).slice(0, KEPT);
      return [id, { ...list, items: latest.map(lean) }];
    }),
  );
  try {
    localStorage.setItem(KEY, JSON.stringify({ version: VERSION, workers }));
  } catch {
    /* storage unavailable: the lists last until the app restarts */
  }
}

let saving: ReturnType<typeof setTimeout> | undefined;
function saveSoon(): void {
  saving ??= setTimeout(() => {
    saving = undefined;
    save();
  }, SAVE_MS);
}

/** Keeps every item that did not change, and the list itself when none did, so its rows don't render again. */
function settled(items: SessionItem[], before: SessionItem[] = []): SessionItem[] {
  const known = new Map(before.map((item) => [item.id, item]));
  const next = items.map((item) => {
    const prior = known.get(item.id);
    return prior && sameData(prior, item) ? prior : item;
  });
  return next.length === before.length && next.every((item, i) => item === before[i]) ? before : next;
}

function put(workerId: string, change: (entry: WorkerEntry | undefined) => WorkerEntry | undefined): void {
  useWorkerSessions.setState((s) => {
    const entry = s.workers[workerId];
    const next = change(entry);
    if (!next || next === entry) return s;
    saveSoon();
    return { workers: { ...s.workers, [workerId]: next } };
  });
}

const same = <T>(next: T, before: T | undefined): T => (before !== undefined && sameData(next, before) ? before : next);

export function recordWorker(workerId: string, list: WorkerList): void {
  put(workerId, (before) => {
    const next: WorkerEntry = {
      items: settled(list.items, before?.items),
      projects: same(list.projects, before?.projects),
      bots: same(list.bots, before?.bots),
      unread: same(list.unread, before?.unread),
      online: true,
    };
    const unchanged =
      before?.online && (['items', 'projects', 'bots', 'unread'] as const).every((key) => next[key] === before[key]);
    return unchanged ? before : next;
  });
}

export const markOffline = (workerId: string) =>
  put(workerId, (entry) => (entry?.online ? { ...entry, online: false } : entry));

const lists = (entry: WorkerEntry | undefined, chatId: string) => entry?.items.some(({ id }) => id === chatId);

/** Changes one listed session, or takes it off the list. */
export function patchWorkerItem(workerId: string, chatId: string, change: (item: SessionItem) => SessionItem | null) {
  put(workerId, (entry) => {
    if (!entry || !lists(entry, chatId)) return entry;
    const items = entry.items.flatMap((item) => (item.id === chatId ? (change(item) ?? []) : item));
    return { ...entry, items };
  });
}

export const markWorkerUnread = (workerId: string, chatId: string) =>
  put(workerId, (entry) =>
    entry && lists(entry, chatId) && !entry.unread.includes(chatId)
      ? { ...entry, unread: [...entry.unread, chatId] }
      : entry,
  );

/** Drops the workers that are no longer paired. */
export function keepWorkers(ids: ReadonlySet<string>): void {
  const { workers } = useWorkerSessions.getState();
  const kept = Object.entries(workers).filter(([id]) => ids.has(id));
  if (kept.length === Object.keys(workers).length) return;
  useWorkerSessions.setState({ workers: Object.fromEntries(kept) });
  saveSoon();
}

export const sessionRef = (workerId: string, { id, custom }: SessionItem): SessionRef => ({
  workerId,
  projectId: custom.noProject ? NO_PROJECT : custom.projectId,
  chatId: id,
});

/** Whether another worker, as last seen, has any: someone new to an empty worker isn't new to the app. */
export const elsewhere = ({ workers }: { workers: Entries }, activeId: string, list: 'items' | 'projects') =>
  Object.entries(workers).some(([id, entry]) => id !== activeId && entry[list].length > 0);

/** A session that can be opened now on a worker other than the active one. */
export function onlineSession(workerId: string, chatId: string): SessionRef | undefined {
  const entry = useWorkerSessions.getState().workers[workerId];
  const item = entry?.online ? entry.items.find(({ id }) => id === chatId) : undefined;
  return item && sessionRef(workerId, item);
}
