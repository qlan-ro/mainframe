/**
 * Ids of a move between staging and a confirmed commit, so an interrupted
 * transfer can be settled later. Never the conversation, the bundle or a token.
 */
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';

export type MoveRecord = MoveLink & { sourceId: string; chatId: string; phase: 'staging' | 'committing' };

const active = new Set<string>();
const listeners = new Set<() => void>();
function notify() {
  for (const listener of listeners) listener();
}

export async function duringMove<T>(id: string, task: () => Promise<T>) {
  active.add(id);
  try {
    return await task();
  } finally {
    active.delete(id);
    notify();
  }
}

const KEY = 'mf:session-moves';
const ID = /^[\w:.+/=-]{1,200}$/;

function valid(value: unknown): value is MoveRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  const ids = ['moveId', 'workerId', 'projectId', 'fingerprint', 'sourceId', 'chatId'];
  return (
    ids.every((k) => typeof r[k] === 'string' && ID.test(r[k])) && ['staging', 'committing'].includes(r.phase as string)
  );
}

function read(): MoveRecord[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter(valid) : [];
  } catch {
    return [];
  }
}

function write(records: MoveRecord[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(records));
  } catch {
    /* Without storage an interrupted move is settled from source status alone. */
  }
}

export const moveRecords = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  save(record: MoveRecord) {
    const { moveId, workerId, projectId, fingerprint, sourceId, chatId, phase } = record;
    write([
      ...read().filter((r) => r.moveId !== moveId),
      { moveId, workerId, projectId, fingerprint, sourceId, chatId, phase },
    ]);
    if (!active.has(moveId)) notify();
  },
  drop(moveId: string) {
    write(read().filter((r) => r.moveId !== moveId));
  },
  of(sourceId: string, chatId: string) {
    return read().filter((r) => r.sourceId === sourceId && r.chatId === chatId && !active.has(r.moveId));
  },
};
