/**
 * What settles a move that a restart or a lost connection cut short, or starts it again: ids, the names of
 * files that stay, and which unsent comments the outbox keeps. Never the conversation, a message or a token.
 */
import type { MoveLink } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { guardedLocalStorage } from '@/lib/guarded-storage';

/**
 * `staging`: no commit was sent. `committing`: only the original's worker knows. `committed`: the chat moved
 * and still has to open there. `cancelled`: it can't move any more and its copy has to go.
 */
const PHASES = ['staging', 'committing', 'committed', 'cancelled'] as const;

export interface MoveRecord extends MoveLink {
  sourceId: string;
  owner?: string;
  chatId: string;
  phase: (typeof PHASES)[number];
  /** The chat's project on the original's worker. */
  localId?: string;
  /** The destination as this device knows it. The link names the worker itself. */
  deviceId?: string;
  /** Cloud's project, which grants access to a project worker. */
  cloudProjectId?: string;
  /** The agent's suggestion this move carries out. */
  requestId?: string;
  /** The provider the person chose. */
  adapterId?: string;
  /** New files that stay out of it. */
  leftOut?: string[];
  /** The outbox record of the comments that were typed and not added to the message. */
  typedId?: string;
  /** The person knows that the chat stayed: they cancelled, or read why. */
  told?: boolean;
}

const KEY = 'mf:session-moves';
const ID = /^[\w:.+/=-]{1,200}$/;
const IDS = ['moveId', 'workerId', 'projectId', 'fingerprint', 'sourceId', 'chatId'];
const OPTIONAL_IDS = ['owner', 'localId', 'deviceId', 'cloudProjectId', 'requestId', 'adapterId', 'typedId'];

function valid(value: unknown): value is MoveRecord {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  const isId = (key: string) => typeof r[key] === 'string' && ID.test(r[key]);
  return (
    IDS.every(isId) &&
    OPTIONAL_IDS.every((key) => r[key] === undefined || isId(key)) &&
    (r.leftOut === undefined || (Array.isArray(r.leftOut) && r.leftOut.every((file) => typeof file === 'string'))) &&
    (r.told === undefined || typeof r.told === 'boolean') &&
    PHASES.some((phase) => phase === r.phase)
  );
}

function read(): MoveRecord[] {
  try {
    const data: unknown = JSON.parse(guardedLocalStorage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter(valid) : [];
  } catch {
    return [];
  }
}

const write = (records: MoveRecord[]) => guardedLocalStorage.setItem(KEY, JSON.stringify(records));

export const moveRecords = {
  all: read,
  begin(record: MoveRecord) {
    // Guarded storage falls back to memory, which cannot recover an interrupted transfer.
    localStorage.setItem(KEY, JSON.stringify([...read(), record]));
  },
  save(record: MoveRecord) {
    write([...read().filter((r) => r.moveId !== record.moveId), record]);
  },
  drop(moveId: string) {
    write(read().filter((r) => r.moveId !== moveId));
  },
};
