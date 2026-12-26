/** The outbox on disk: one key per record, so that windows never write each other's. Nothing here throws. */
import { canWrite } from './windows';
import { parsed, stored, type OutboxRecord } from './record';

export const PREFIX = 'mf:outbox:';
const MAX_CHARS = 2_000_000;
/** The text of commented files stops at half of it: past that a message itself might not be saved. */
const MAX_WITH_SOURCES = 1_000_000;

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

/** Without the commented files' text when that is what does not fit. */
function put(record: OutboxRecord, used: number, room: number): boolean {
  const json = stored(record, room) ?? '';
  const fits = used + json.length <= MAX_CHARS;
  try {
    if (fits) localStorage.setItem(PREFIX + record.id, json);
    if (fits || room <= 0) return fits;
  } catch (error) {
    if (room <= 0) throw error;
  }
  return put(record, used, 0);
}

/** Writes what may be written, and marks a record the storage refused. */
export function write(record: OutboxRecord): OutboxRecord {
  if (!canWrite()) return { ...record, unsaved: true };
  const { unsaved: _, ...saved } = record;
  if (stored(record, 0) === undefined) return saved;
  try {
    const others = keys().filter((key) => key !== PREFIX + record.id);
    const used = others.reduce((sum, key) => sum + (localStorage.getItem(key)?.length ?? 0), 0);
    if (!put(record, used, MAX_WITH_SOURCES - used)) throw new Error('The outbox is full.');
    return saved;
  } catch (error) {
    console.warn('[outbox] could not save a message', { id: record.id, error });
    return { ...record, unsaved: true };
  }
}

export function erase(id: string): boolean {
  if (!canWrite()) return false;
  try {
    localStorage.removeItem(PREFIX + id);
    return true;
  } catch (error) {
    console.warn('[outbox] could not remove a stored message', { id, error });
    return false;
  }
}
