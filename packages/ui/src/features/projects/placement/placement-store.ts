/**
 * Where this person's private bots run (D57). Ids and bot names only: never a
 * token, instructions or transcript. Kept on this device.
 */
import { create } from 'zustand';

const KEY = 'mf:bot-placement';
export const LOCAL_WORKER = 'local';
export const ASSISTANT = 'assistant';

/** A conversation on a worker, in that worker's project. */
export interface Placed {
  workerId: string;
  projectId: string;
  chatId: string;
}

/** A private specialist created on another worker, listed under the project here. */
export interface RemoteBot {
  workerId: string;
  projectId: string;
  botId: string;
  name: string;
}

export interface Placement {
  defaultWorker?: string;
  assistantWorker?: string;
  coordinators: Record<string, string>;
  /** Conversations that started: they never move. */
  pins: Record<string, Placed>;
  /** Opened on another worker and not yet known to have started. */
  opened: Record<string, Placed>;
  remoteBots: Record<string, RemoteBot[]>;
}

export interface Origin {
  workerId: string;
  projectId: string;
}

export const originKey = ({ workerId, projectId }: Origin) => JSON.stringify([workerId, projectId]);

const isText = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isRecord = (v: unknown): v is Record<string, unknown> => v != null && typeof v === 'object';

function isPlaced(v: unknown): v is Placed {
  return isRecord(v) && isText(v.workerId) && isText(v.projectId) && isText(v.chatId);
}

function isRemoteBot(v: unknown): v is RemoteBot {
  return isRecord(v) && isText(v.workerId) && isText(v.projectId) && isText(v.botId) && isText(v.name);
}

function entries<T>(v: unknown, keep: (item: unknown) => item is T): Record<string, T> {
  if (!isRecord(v)) return {};
  return Object.fromEntries(Object.entries(v).filter((e): e is [string, T] => keep(e[1])));
}

/** An older app saved the copy it made of a bot for all projects like this. The bot has no project now. */
const isCopy = (bot: RemoteBot & { personal?: boolean }) => bot.personal === true;

const botList = (v: unknown): v is RemoteBot[] => Array.isArray(v) && v.every(isRemoteBot);

export function readPlacement(): Placement {
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    raw = {};
  }
  const v = isRecord(raw) ? raw : {};
  const remoteBots = Object.entries(entries(v.remoteBots, botList));
  return {
    defaultWorker: isText(v.defaultWorker) ? v.defaultWorker : undefined,
    assistantWorker: isText(v.assistantWorker) ? v.assistantWorker : undefined,
    coordinators: entries(v.coordinators, isText),
    pins: entries(v.pins, isPlaced),
    opened: entries(v.opened, isPlaced),
    remoteBots: Object.fromEntries(remoteBots.map(([origin, bots]) => [origin, bots.filter((bot) => !isCopy(bot))])),
  };
}

export const usePlacement = create<Placement>(() => readPlacement());

function save(change: (p: Placement) => Partial<Placement>): void {
  usePlacement.setState(change);
  try {
    localStorage.setItem(KEY, JSON.stringify(usePlacement.getState()));
  } catch {
    /* storage unavailable: the choice lasts until the app restarts */
  }
}

export const defaultWorkerOf = (p: Placement) => p.defaultWorker ?? LOCAL_WORKER;

export function setDefaultWorker(workerId: string): void {
  save(() => ({ defaultWorker: workerId }));
}

/** `undefined` follows the default worker. */
export function setAssistantWorker(workerId: string | undefined): void {
  save(() => ({ assistantWorker: workerId }));
}

export function setCoordinatorWorker(origin: Origin, workerId: string | undefined): void {
  save(({ coordinators }) => {
    const next = { ...coordinators };
    if (workerId) next[originKey(origin)] = workerId;
    else delete next[originKey(origin)];
    return { coordinators: next };
  });
}

export function recordOpened(slot: string, placed: Placed): void {
  save(({ opened }) => ({ opened: { ...opened, [slot]: placed } }));
}

export function pinConversation(slot: string, placed: Placed): void {
  save(({ pins, opened }) => {
    const rest = { ...opened };
    delete rest[slot];
    return { pins: { ...pins, [slot]: placed }, opened: rest };
  });
}

export function forgetOpened(slot: string): void {
  save(({ opened }) => {
    const rest = { ...opened };
    delete rest[slot];
    return { opened: rest };
  });
}

export function addRemoteBot(origin: Origin, bot: RemoteBot): void {
  const key = originKey(origin);
  save(({ remoteBots }) => {
    const list = (remoteBots[key] ?? []).filter((b) => b.workerId !== bot.workerId || b.botId !== bot.botId);
    return { remoteBots: { ...remoteBots, [key]: [...list, bot] } };
  });
}

export function renameRemoteBot(origin: Origin, workerId: string, botId: string, name: string): void {
  const key = originKey(origin);
  save(({ remoteBots }) => ({
    remoteBots: {
      ...remoteBots,
      [key]: (remoteBots[key] ?? []).map((b) => (b.workerId === workerId && b.botId === botId ? { ...b, name } : b)),
    },
  }));
}

export function removeRemoteBot(origin: Origin, workerId: string, botId: string): void {
  const key = originKey(origin);
  save(({ remoteBots }) => ({
    remoteBots: {
      ...remoteBots,
      [key]: (remoteBots[key] ?? []).filter((b) => b.workerId !== workerId || b.botId !== botId),
    },
  }));
}

/** A replaced coordinator starts a new conversation, which may run on any worker. */
export function unpinConversation(slot: string): void {
  save(({ pins, opened }) => {
    const [nextPins, nextOpened] = [{ ...pins }, { ...opened }];
    delete nextPins[slot];
    delete nextOpened[slot];
    return { pins: nextPins, opened: nextOpened };
  });
}

/** The worker a coordinator or the assistant would start on now. */
export function preferredWorker(p: Placement, origin?: Origin): string {
  return (origin ? p.coordinators[originKey(origin)] : p.assistantWorker) ?? defaultWorkerOf(p);
}

export const coordinatorSlot = (origin: Origin) => `coordinator:${originKey(origin)}`;

/** The worker whose settings `origin`'s coordinator follows: where it stays, or where it would start. */
export function coordinatorWorker(p: Placement, origin: Origin): string {
  const pin = p.pins[coordinatorSlot(origin)];
  if (pin) return pin.workerId;
  // A project elsewhere already runs its coordinator in this one.
  const placedHere = [...Object.values(p.pins), ...Object.values(p.opened)].some(
    (placed) => placed.workerId === origin.workerId && placed.projectId === origin.projectId,
  );
  return placedHere ? origin.workerId : preferredWorker(p, origin);
}

export function replaceWorkerDefaults(id: string, replacement: string) {
  save((p) => ({
    defaultWorker: p.defaultWorker === id ? replacement : p.defaultWorker,
    assistantWorker: p.assistantWorker === id ? replacement : p.assistantWorker,
    coordinators: Object.fromEntries(
      Object.entries(p.coordinators).map(([key, value]) => [key, value === id ? replacement : value]),
    ),
  }));
}
