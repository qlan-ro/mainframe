/**
 * The one owner of a message the daemon does not have yet, whatever sent it. A record leaves when the daemon has the
 * message, when the person removes it, or when the message box it went back to was sent or cleared. Everything else
 * only shows records.
 */
import type { AppendMessage } from '@assistant-ui/react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { onWorkersForgotten } from '@/lib/unsent-shelf';
import { isDraftSessionId } from '@/store/layout-persist';
import { useCloudAccount } from '@/features/cloud/account';
import type { DraftCfg } from '@/features/sessions/runtime/draft-config';
import { erase, PREFIX, read, readAll, write } from './disk';
import { importHeldQueue } from './import-held-queue';
import { orphaned, parsed, type OutboxRecord, type OutboxState } from './record';
import { alone, liveWindows, openWindow, thisWindow } from './windows';

export const useOutbox = create<{ records: readonly OutboxRecord[] }>(() => ({ records: [] }));

const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
/** Where a draft's records wait while no draft of their worker is open. */
const NO_DRAFT = '__LOCALID_closed';

const all = () => useOutbox.getState().records;
const remembered = (id: string | undefined) => all().find((record) => record.id === id);
const forget = (ids: ReadonlySet<string>) =>
  useOutbox.setState({ records: all().filter((record) => !ids.has(record.id)) });

function remember(record: OutboxRecord): OutboxRecord {
  const others = all().filter(({ id }) => id !== record.id);
  useOutbox.setState({ records: [...others, record].sort((a, b) => a.at - b.at) });
  return record;
}

/** Another window's newer copy, with the files only this one has. */
function withBytes(newer: OutboxRecord, own: OutboxRecord | undefined): OutboxRecord {
  if (!own || own.key !== newer.key) return newer;
  const message = newer.message && {
    ...newer.message,
    attachments: own.message?.attachments,
    sendMeta: own.message?.sendMeta,
  };
  return { ...newer, message, draft: own.draft, setup: own.setup, lost: own.lost };
}

/** The record as it stands in any window; undefined once one of them has settled it. */
function fresh(id: string): OutboxRecord | undefined {
  const own = remembered(id);
  const disk = read(id);
  if (disk === 'denied') return own;
  if (disk) return own && own.rev >= disk.rev ? own : withBytes(disk, own);
  if (!own || own.unsaved || own.temporary !== false) return own;
  forget(new Set([id]));
  return undefined;
}

/** Reads what other windows stored, before a choice about several records. */
export function refresh(): void {
  for (const { id } of [...all(), ...readAll()]) {
    const record = fresh(id);
    if (record && record !== remembered(id)) remember(record);
  }
}

const accountOf = (worker: string) =>
  isWorkspace(worker) ? (useCloudAccount.getState().account?.profile.id ?? '') : '';

/** Whether a record belongs to the worker and account in use, and to `chat` when given. */
export function isHere({ worker, account, chat }: OutboxRecord, inChat?: string): boolean {
  const active = getActiveDaemon().id;
  return worker === active && account === accountOf(active) && (inChat === undefined || chat === inChat);
}

export const recordsOf = (chat: string): OutboxRecord[] => all().filter((record) => isHere(record, chat));
export const recordsHere = (): OutboxRecord[] => all().filter((record) => isHere(record));
export const getRecord = (id: string | undefined): OutboxRecord | undefined => remembered(id);
export const useRecordsOf = (chat: string): readonly OutboxRecord[] =>
  useOutbox(useShallow((s) => s.records.filter((record) => isHere(record, chat))));

type NewRecord = Pick<OutboxRecord, 'chat'> & Partial<Omit<OutboxRecord, 'account' | 'worker' | 'rev' | 'by'>>;

export function add(input: NewRecord): string {
  const id = input.id ?? crypto.randomUUID();
  const worker = getActiveDaemon().id;
  const setup = input.setup && { temporary: input.setup.temporary === true };
  const own = { id, worker, account: accountOf(worker), rev: 0, by: thisWindow() };
  remember(write({ key: crypto.randomUUID(), state: 'sending', at: Date.now(), ...setup, ...input, ...own }));
  return id;
}

/** Moves the record on, from one of `states` as it stands in any window. Undefined when it has left them. */
export function change(
  id: string | undefined,
  states: readonly OutboxState[],
  edit: (record: OutboxRecord) => Partial<OutboxRecord>,
): OutboxRecord | undefined {
  const current = id === undefined ? undefined : fresh(id);
  if (!current || !states.includes(current.state)) return undefined;
  return remember(write({ ...current, by: thisWindow(), ...edit(current), rev: current.rev + 1 }));
}

/** Runs one action on the fresh record, as the only one in every window. */
export function claim<T>(
  id: string,
  states: readonly OutboxState[],
  act: (record: OutboxRecord) => Promise<T>,
): Promise<T | undefined> {
  return alone(PREFIX + id, async () => {
    const record = fresh(id);
    return record && states.includes(record.state) ? act(record) : undefined;
  });
}

// ── Leaving ──────────────────────────────────────────────────────────────────

type Left = (record: OutboxRecord, accepted: boolean) => void;
const watchers = new Set<Left>();
export function onLeft(watcher: Left): () => void {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}

function leave(records: readonly OutboxRecord[], accepted: boolean): void {
  if (records.length === 0) return;
  for (const { id } of records) erase(id);
  forget(new Set(records.map(({ id }) => id)));
  for (const record of records) for (const watcher of [...watchers]) watcher(record, accepted);
}

/** The person removed it. Not when it has left `states`, or the window `by`, meanwhile. */
export function drop(id: string | undefined, states?: readonly OutboxState[], by?: string): void {
  const record = id === undefined ? undefined : fresh(id);
  if (!record || (by !== undefined && record.by !== by)) return;
  if (states?.includes(record.state) ?? true) leave([record], false);
}
/** What a row's Remove may take away: not a message on its way. */
export const REMOVABLE: readonly OutboxState[] = ['failed', 'uncertain', 'returned', 'asking'];

/** The daemon has it. What a Cloud task still needs stays, without the message (`reconcile.ts`). */
export function accept(id: string): void {
  const record = remembered(id);
  if (!record || record.state === 'accepted') return;
  if (!record.setup?.taskKey?.startsWith('issue:')) return leave([record], true);
  const { taskKey, projectId, adapterId } = record.setup;
  const rest = { message: undefined, draft: undefined, reason: undefined, setup: { taskKey, projectId, adapterId } };
  const next = write({ ...record, ...rest, state: 'accepted', rev: record.rev + 1 });
  remember(next);
  for (const watcher of [...watchers]) watcher(record, true);
}

export const purge = (gone: (record: OutboxRecord) => boolean): void => leave(all().filter(gone), false);
export const purgeChat = (chat: string): void => purge((record) => isHere(record, chat));
export const clearPlaced = (chat: string): void =>
  leave(
    recordsOf(chat).filter(({ state, by }) => state === 'placed' && by === thisWindow()),
    false,
  );

/** What a message back in the box was the start of. The one sent from there carries it on; its words have the prompt. */
export function setupInBox(chat: string): DraftCfg | undefined {
  const placed = recordsOf(chat).find(({ state, by, setup }) => state === 'placed' && by === thisWindow() && setup);
  return placed?.setup && { ...placed.setup, task: undefined };
}

// ── Drafts ───────────────────────────────────────────────────────────────────

const EVERY: readonly OutboxState[] = ['sending', 'failed', 'uncertain', 'asking', 'returned', 'placed'];
function moveAll(test: (record: OutboxRecord) => boolean, chat: string): void {
  for (const { id } of all().filter(test)) change(id, EVERY, () => ({ chat, messageId: undefined }));
}

/** The draft became a chat: everything it still had goes along. */
export const moveDraft = (draft: string, chat: string): void => moveAll((record) => isHere(record, draft), chat);

/** A worker switch ends every open draft; the ids of the next ones are new. */
export const closeDrafts = (): void =>
  moveAll((record) => isDraftSessionId(record.chat) && record.by === thisWindow(), NO_DRAFT);

/** Its chat goes on on another worker, which gave it none of the ids it has here. */
export const rehome = (
  id: string,
  states: readonly OutboxState[],
  { workerId: worker, chatId: chat }: { workerId: string; chatId: string },
  edit: (record: OutboxRecord) => Partial<OutboxRecord>,
): OutboxRecord | undefined =>
  change(id, states, (record) => ({
    ...{ worker, account: accountOf(worker), chat, messageId: undefined, projectId: undefined },
    ...edit(record),
  }));

/**
 * The draft goes to another worker, with what its message box holds. Answers how many rows wait here instead: they
 * were written for this worker.
 */
export function carryDraft(draft: string, workerId: string): number {
  const inBox = recordsOf(draft).filter(({ state, by }) => state === 'placed' && by === thisWindow());
  for (const { id } of inBox) {
    rehome(id, ['placed'], { workerId, chatId: NO_DRAFT }, ({ draft: written }) => ({
      setup: undefined,
      ...(written && { message: undefined, draft: { ...written, items: [], references: {} } }),
    }));
  }
  return recordsOf(draft).filter(({ state }) => state === 'failed' || state === 'uncertain').length;
}

export function reopenDrafts(draft: string): void {
  if (isDraftSessionId(draft)) moveDraft(NO_DRAFT, draft);
}

// ── The message's link to its record ─────────────────────────────────────────

const META_KEY = 'mainframeOutboxId';
export const outboxMetadata = (id: string): { custom: Record<string, unknown> } => ({ custom: { [META_KEY]: id } });
export function outboxIdOf(message: Pick<AppendMessage, 'metadata'>): string | undefined {
  const id = message.metadata?.custom?.[META_KEY];
  return typeof id === 'string' ? id : undefined;
}

// ── Windows ──────────────────────────────────────────────────────────────────

const IN_FLIGHT: readonly OutboxState[] = ['sending', 'asking', 'placed'];
/** Takes over what a window that is gone was doing. */
export async function adoptOrphans(): Promise<void> {
  const alive = await liveWindows();
  for (const { id, by, chat, state } of all()) {
    const lostDraft = isDraftSessionId(chat) && chat !== NO_DRAFT;
    if (!by || alive.has(by) || (!IN_FLIGHT.includes(state) && !lostDraft)) continue;
    change(id, EVERY, (record) => ({ ...orphaned(record), ...(lostDraft && { chat: NO_DRAFT }) }));
  }
}

/** This window starts. Resolves how many records were too old to keep. */
export async function openOutbox(): Promise<number> {
  openWindow();
  importHeldQueue(accountOf);
  const found = readAll();
  const old = found.filter((record) => Date.now() - record.at > KEPT_MS);
  for (const { id } of old) erase(id);
  useOutbox.setState({ records: found.filter((record) => !old.includes(record)) });
  await adoptOrphans();
  return old.length;
}

onWorkersForgotten((gone) => purge(({ worker }) => gone(worker)));

if (typeof window !== 'undefined') {
  window.addEventListener('storage', ({ key, newValue }) => {
    if (key === null) return all().forEach((record) => remember(write(record)));
    if (!key.startsWith(PREFIX)) return;
    const own = remembered(key.slice(PREFIX.length));
    const newer = parsed(newValue);
    if (newer && newer.rev > (own?.rev ?? -1)) remember(withBytes(newer, own));
    if (newValue === null && own && !own.unsaved && own.temporary === false) forget(new Set([own.id]));
  });
}
