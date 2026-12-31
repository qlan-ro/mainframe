/**
 * The session list of each of this person's workers, as last read. The active
 * worker's own list is copied here while it is on screen, so its sessions stay
 * in the sidebar after a switch. Kept on this device: titles, names and ids,
 * never a token or a transcript.
 */
import { create } from 'zustand';
import type { BotDirectory, Project, ProjectBot } from '@qlan-ro/mainframe-types';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { SessionRef } from '../navigation-turn';
import { checkInternet } from '@/lib/internet';
import type { SessionItem } from '../view-model/chat-to-thread-custom';
import { sameData } from '../view-model/same-data';
import { sessionStatus } from '../view-model/session-status';

const KEY = 'mf:worker-sessions';
const VERSION = 1;
const KEPT = 100;
const SAVE_MS = 2000;
const SAVE_ANSWER_MS = 60_000;

/** A private bot, in the project or in none (`NO_PROJECT`). An older worker sends no face. */
export type WorkerBot = Pick<ProjectBot, 'id' | 'name' | 'coordinator' | 'chatId'> &
  Partial<Pick<ProjectBot, 'face'>> & { projectId: string };
export type WorkerBots = Readonly<Record<string, WorkerBot>>;

export interface WorkerList {
  /** What the sidebar lists, without archived, delegated and automation chats. Each `id` is the worker's own. */
  items: SessionItem[];
  projects: Project[];
  /** By the bot's id, with a chat or without. */
  bots: WorkerBots;
}
export interface WorkerEntry extends WorkerList {
  /** The worker answered the last time it was asked. */
  online: boolean;
  /** Kept from an earlier run, and not asked yet in this one. */
  unasked?: boolean;
  /** When it last answered, while it is offline. */
  answeredAt?: number;
}

/** When each worker last answered. Outside the store: it moves with every read, and nothing shows it until one is lost. */
const answered = new Map<string, number>();

type Entries = Readonly<Record<string, WorkerEntry>>;

const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object';
const isList = (v: unknown): v is WorkerList =>
  isRecord(v) && [v.items, v.projects].every(Array.isArray) && isRecord(v.bots);

/** An older app kept only the bots with a chat, by that chat. */
function savedBots({ bots, items }: WorkerList): WorkerBots {
  const projectOf = (chatId: string) => {
    const custom = items.find(({ id }) => id === chatId)?.custom;
    return custom?.noProject ? NO_PROJECT : (custom?.projectId ?? '');
  };
  return Object.fromEntries(
    Object.entries<Partial<WorkerBot>>(bots).map(([id, bot]) => [
      id,
      { id, chatId: id, projectId: projectOf(id), ...bot } as WorkerBot,
    ]),
  );
}

function readSaved(): Entries {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (!isRecord(saved) || saved.version !== VERSION || !isRecord(saved.workers)) return {};
    return Object.fromEntries(
      Object.entries(saved.workers).flatMap(([id, list]) =>
        isList(list) ? [[id, { ...list, bots: savedBots(list), online: false, unasked: true }]] : [],
      ),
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
    outcome: _outcome,
    waitingText: _request,
    failureReason: _failure,
    ...custom
  } = item.custom;
  return { ...item, custom };
}

let savedAt = 0;
function save(): void {
  savedAt = Date.now();
  const workers = Object.fromEntries(
    Object.entries(useWorkerSessions.getState().workers).map(([id, { items, projects, bots, answeredAt }]) => {
      const latest = [...items].sort((a, b) => b.custom.updatedAt - a.custom.updatedAt).slice(0, KEPT);
      return [id, { items: latest.map(lean), projects, bots, answeredAt: answered.get(id) ?? answeredAt }];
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

/** It answered without a new list. Kept once a minute, for a restart. */
export function noteAnswer(workerId: string): void {
  answered.set(workerId, Date.now());
  if (Date.now() - savedAt > SAVE_ANSWER_MS) saveSoon();
}

export function recordWorker(workerId: string, list: WorkerList): void {
  answered.set(workerId, Date.now());
  saveSoon();
  put(workerId, (before) => {
    const next: WorkerEntry = {
      items: settled(list.items, before?.items),
      projects: same(list.projects, before?.projects),
      bots: same(list.bots, before?.bots),
      online: true,
    };
    const unchanged =
      before?.online && (['items', 'projects', 'bots'] as const).every((key) => next[key] === before[key]);
    return unchanged ? before : next;
  });
}

export const botsIn = (projectId: string, { bots }: Pick<BotDirectory, 'bots'>): WorkerBot[] =>
  bots.flatMap(({ id, name, coordinator, face, chatId, removedAt }) =>
    removedAt ? [] : [{ id, name, coordinator, face, chatId, projectId }],
  );

export const byId = (bots: readonly WorkerBot[]): WorkerBots => Object.fromEntries(bots.map((bot) => [bot.id, bot]));

/** Takes a bot this app made, changed or removed there, before the worker is read again. */
export function recordBot(workerId: string, projectId: string, bot: ProjectBot): void {
  put(workerId, (entry) => {
    if (!entry) return entry;
    const others = Object.values(entry.bots).filter(({ id }) => id !== bot.id);
    return { ...entry, bots: byId([...others, ...botsIn(projectId, { bots: [bot] })]) };
  });
}

/** The bot whose own chat it is. */
export const botOfChat = (list: Pick<WorkerList, 'bots'> | undefined, chatId: string): WorkerBot | undefined =>
  list && Object.values(list.bots).find((bot) => bot.chatId === chatId);

export function markOffline(workerId: string): void {
  void checkInternet();
  put(workerId, (entry) => {
    if (!entry || (!entry.online && !entry.unasked)) return entry;
    return { ...entry, online: false, unasked: false, answeredAt: answered.get(workerId) ?? entry.answeredAt };
  });
}

/** The agents that worked on a worker the last time it answered. */
export const workingOn = (entry: WorkerEntry | undefined): number =>
  entry?.items.filter(({ custom }) => sessionStatus(custom) === 'running').length ?? 0;

const lists = (entry: WorkerEntry | undefined, chatId: string) => entry?.items.some(({ id }) => id === chatId);

/** Changes one listed session, or takes it off the list. */
export function patchWorkerItem(workerId: string, chatId: string, change: (item: SessionItem) => SessionItem | null) {
  put(workerId, (entry) => {
    if (!entry || !lists(entry, chatId)) return entry;
    const items = entry.items.flatMap((item) => (item.id === chatId ? (change(item) ?? []) : item));
    return { ...entry, items };
  });
}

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
