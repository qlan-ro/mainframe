/** The outbox on disk: one key per record, so that windows never write each other's. Nothing here throws. */
import { parsed, stored, type OutboxRecord } from './record';

export const PREFIX = 'mf:outbox:';
const MAX_CHARS = 2_000_000;

const keys = (): string[] =>
  Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '').filter((key) =>
    key.startsWith(PREFIX),
  );

export function readAll(): OutboxRecord[] {
  try {
    return keys().flatMap((key) => parsed(localStorage.getItem(key)) ?? []);
  } catch (error) {
    console.warn('[outbox] could not read the stored messages', error);
    return [];
  }
}

/** `denied`: the storage did not answer, which says nothing about the record. */
export function read(id: string): OutboxRecord | 'denied' | undefined {
  try {
    return parsed(localStorage.getItem(PREFIX + id));
  } catch {
    return 'denied';
  }
}

/** Writes what may be written, and marks a record the storage refused. */
export function write(record: OutboxRecord): OutboxRecord {
  const { unsaved: _, ...saved } = record;
  const json = stored(record);
  if (json === undefined) return saved;
  try {
    const others = keys().filter((key) => key !== PREFIX + record.id);
    const used = others.reduce((sum, key) => sum + (localStorage.getItem(key)?.length ?? 0), 0);
    if (used + json.length > MAX_CHARS) throw new Error('The outbox is full.');
    localStorage.setItem(PREFIX + record.id, json);
    return saved;
  } catch (error) {
    console.warn('[outbox] could not save a message', { id: record.id, error });
    return { ...record, unsaved: true };
  }
}

export function erase(id: string): void {
  try {
    localStorage.removeItem(PREFIX + id);
  } catch (error) {
    console.warn('[outbox] could not remove a stored message', { id, error });
  }
}
