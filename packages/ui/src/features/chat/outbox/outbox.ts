import type { AppendMessage } from '@assistant-ui/react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { onWorkersForgotten } from '@/lib/unsent-shelf';
import { isDraftSessionId } from '@/store/layout-persist';
import { erase, read, readAll, write } from './disk';
import { isOwn } from '../composer/draft-content/draft-content-store';
import { forgetLegacy, importHeldQueue } from './import-held-queue';
import { orphaned, type OutboxRecord, type OutboxState } from './record';
import { useOutboxPlace, belongs, isHere, scope, type Scope } from './scope';
import { canWrite, opened, thisWindow, whileAbsent } from './windows';

export { isHere, scope };
export const useOutbox = create<{ records: readonly OutboxRecord[] }>(() => ({ records: [] }));
const KEPT_MS = 90 * 24 * 60 * 60 * 1000;
/** Where a new session's messages wait for the next one. */
export const NO_DRAFT = '__LOCALID_closed';
const all = () => useOutbox.getState().records;
export const getRecord = (id?: string) => all().find((record) => record.id === id);
export const recordsOf = (chat: string) => all().filter((record) => isHere(record, chat));
export const recordsHere = () => all().filter((record) => isHere(record));
export function useRecordsOf(chat: string): readonly OutboxRecord[] {
  const place = useOutboxPlace();
  return useOutbox(useShallow((s) => s.records.filter((record) => record.chat === chat && belongs(record, place))));
}

function remember(record: OutboxRecord) {
  const others = all().filter(({ id }) => id !== record.id);
  useOutbox.setState({ records: [...others, record].sort((a, b) => a.at - b.at) });
  return record;
}

type Fields = Partial<Omit<OutboxRecord, 'id' | 'by' | 'token'>>;
export type NewRecord = Fields & { id?: string };

export class OutboxSaveError extends Error {
  constructor() {
    super('Couldn’t save your message.');
  }
}

export function add({ worker, account, chat, cloud, database }: Scope, input: NewRecord, durable = false): string {
  const id = canWrite() && input.id && !getRecord(input.id) && !read(input.id) ? input.id : crypto.randomUUID();
  const setup = input.setup && { temporary: input.setup.temporary === true };
  const record = write({
    key: crypto.randomUUID(),
    state: 'sending',
    at: Date.now(),
    ...setup,
    ...input,
    id,
    worker,
    account,
    chat,
    database,
    cloud: input.setup?.taskKey?.startsWith('issue:') || input.cloud ? cloud : undefined,
    by: thisWindow(),
  });
  if (durable && record.unsaved) throw new OutboxSaveError();
  return remember(record).id;
}

export function change(
  id: string | undefined,
  states: readonly OutboxState[],
  edit: (r: OutboxRecord) => Fields,
  token?: symbol,
  durable = false,
  keep = false,
) {
  const current = getRecord(id);
  if (!current || current.token !== token || !states.includes(current.state)) return;
  const updated = { ...current, ...edit(current), by: current.by, id: current.id, token: keep ? token : undefined };
  const removed = updated.temporary !== true || current.temporary === true || erase(current.id);
  const next = removed ? write(updated) : { ...updated, unsaved: true as const };
  if (durable && next.unsaved) return;
  if (!next.unsaved && current.unsaved) forgetLegacy(current.id);
  return remember(next);
}

export function reserve(
  id: string,
  states: readonly OutboxState[],
  edit: (r: OutboxRecord) => Fields = () => ({}),
  durable = false,
) {
  const before = getRecord(id);
  if (!before || before.token || !states.includes(before.state)) return;
  const token = Symbol();
  const held = write({ ...before, ...edit(before), token });
  if (durable && held.unsaved) return;
  remember(held);
  const current = () => getRecord(id)?.token === token;
  const finish = (fields: Fields, save = false) => change(id, [held.state], () => fields, token, save);
  const release = () => {
    const now = getRecord(id);
    if (!now || now.token !== token || consumeAnswer(id, token)) return;
    remember(
      write({ ...before, temporary: now.temporary, cloud: now.cloud, chat: now.chat, messageId: now.messageId }),
    );
  };
  return { before, held, token, current, finish, release };
}

type Left = (record: OutboxRecord, accepted: boolean) => void;
const watchers = new Set<Left>();
export function onLeft(watcher: Left) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}
function leave(record: OutboxRecord, accepted = false) {
  if (canWrite() && record.temporary !== true && (!forgetLegacy(record.id) || !erase(record.id))) return false;
  useOutbox.setState({ records: all().filter((r) => r.id !== record.id) });
  for (const watcher of watchers) watcher(record, accepted);
  return true;
}
export function drop(id: string | undefined, states?: readonly OutboxState[], token?: symbol) {
  const r = getRecord(id);
  return !!r && r.token === token && (!states || states.includes(r.state)) && leave(r);
}
export const REMOVABLE: readonly OutboxState[] = ['failed', 'uncertain', 'returned', 'asking'];

export function accept(id: string, token?: symbol) {
  const r = getRecord(id);
  if (!r || r.token !== token || r.state === 'accepted') return;
  if (!r.cloud || !r.setup?.taskKey?.startsWith('issue:')) return leave(r, true);
  const { taskKey, projectId, adapterId } = r.setup;
  change(
    id,
    [r.state],
    () => ({
      state: 'accepted',
      pending: undefined,
      answer: undefined,
      message: undefined,
      draft: undefined,
      original: undefined,
      lost: undefined,
      localFiles: undefined,
      fileNames: undefined,
      reason: undefined,
      setup: { taskKey, projectId, adapterId },
      maybe: undefined,
      inQueue: undefined,
    }),
    token,
  );
  for (const watcher of watchers) watcher(r, true);
}

export function answerFields({ answer, state }: OutboxRecord) {
  const common = { answer: undefined, written: undefined, inQueue: undefined };
  if (state === 'placed' && answer) return { ...common, maybe: answer === 'uncertain' ? true : undefined } as const;
  if (answer === 'taken') return { ...common, state: 'returned', maybe: undefined, key: crypto.randomUUID() } as const;
  if (answer === 'back')
    return { ...common, state: 'returned', stopped: true, maybe: undefined, key: crypto.randomUUID() } as const;
  if (answer === 'refused') return { ...common, state: 'failed', maybe: undefined } as const;
  if (answer === 'uncertain') return { ...common, state: 'uncertain', maybe: true } as const;
}

export function consumeAnswer(id: string, token?: symbol) {
  const r = getRecord(id);
  if (!r?.answer || r.token !== token) return false;
  if (r.answer === 'sent') accept(id, token);
  else if (r.answer === 'removed') drop(id, undefined, token);
  else change(id, [r.state], () => answerFields(r)!, token);
  // A refused erase must not leave the row locked or make it sendable again.
  if (getRecord(id)?.answer) change(id, [r.state], () => ({ state: 'accepted', cloud: undefined }), token);
  return true;
}

export function purge(gone: (r: OutboxRecord) => boolean) {
  for (const r of all().filter(gone)) leave(r);
}
export const purgeChat = (chat: string, place = scope(chat)) => purge((r) => belongs(r, place) && r.chat === chat);
export const placedIn = (chat: string) => recordsOf(chat).filter((r) => r.state === 'placed' && !r.typed && !r.aside);
export function protectDraft(chat: string) {
  for (const r of recordsOf(chat)) {
    if (r.state !== 'placed' || r.temporary === true) continue;
    change(r.id, ['placed'], () => ({ temporary: true }), r.token, false, true);
  }
}
export function clearPlaced(chat: string) {
  for (const r of placedIn(chat)) drop(r.id, ['placed']);
}
export function setupInBox(chat: string) {
  const setup = placedIn(chat).find((r) => r.setup)?.setup;
  return setup && { ...setup, task: undefined };
}

export function moveDraft(draft: string, chat: string, place = scope(draft)) {
  for (const r of all())
    if (r.chat === draft && belongs(r, place) && r.state !== 'accepted')
      change(r.id, [r.state], () => ({ chat, messageId: undefined }), r.token, false, true);
}
export function closeDrafts() {
  for (const r of recordsHere()) if (isDraftSessionId(r.chat)) moveDraft(r.chat, NO_DRAFT);
}

export function reopenDrafts(draft: string, boxId?: string) {
  if (!isDraftSessionId(draft)) return;
  for (const r of recordsOf(NO_DRAFT)) {
    if (r.box && !r.typed && r.id !== boxId) continue;
    change(r.id, [r.state], () => ({ chat: draft }), r.token, false, true);
  }
}
export function carryDraft(draft: string, worker: string) {
  const { account } = scope(NO_DRAFT, 0, worker);
  for (const r of placedIn(draft)) {
    const name = r.message?.sendMeta?.turnContext?.fileReference?.name;
    change(
      r.id,
      ['placed'],
      () => ({
        worker,
        account,
        chat: NO_DRAFT,
        database: undefined,
        cloud: undefined,
        setup: undefined,
        original: undefined,
        message: undefined,
        projectId: undefined,
        messageId: undefined,
        lost: name ? [...(r.lost ?? []), name] : r.lost,
        draft: r.draft && { ...r.draft, items: r.draft.items.filter(isOwn), references: {} },
      }),
      undefined,
      true,
    );
  }
  return recordsOf(draft).filter((r) => r.state === 'failed' || r.state === 'uncertain').length;
}

const META_KEY = 'mainframeOutboxId';
export const outboxMetadata = (id: string) => ({ custom: { [META_KEY]: id } });
export function outboxIdOf(message: Pick<AppendMessage, 'metadata'>) {
  const id = message.metadata?.custom?.[META_KEY];
  return typeof id === 'string' ? id : undefined;
}

export async function adoptOrphans(expire = false) {
  await opened;
  let expired = 0;
  const owners = new Set(readAll().map((r) => r.by));
  owners.delete(thisWindow());
  for (const by of owners)
    await whileAbsent(by, () => {
      for (const r of readAll()) {
        if (r.by !== by || getRecord(r.id)) continue;
        const chat = isDraftSessionId(r.chat) ? NO_DRAFT : r.chat;
        const mine = write({ ...orphaned(r), chat, by: thisWindow() });
        if (mine.unsaved) continue;
        if (expire && !r.box && !r.aside && Date.now() - r.at > KEPT_MS && erase(r.id)) expired++;
        else {
          remember(mine);
          if (mine.state !== 'asking') consumeAnswer(mine.id);
        }
      }
    });
  return expired;
}

export async function openOutbox() {
  await opened;
  for (const r of all()) if (r.unsaved) remember(write(r));
  await whileAbsent('legacy', () => importHeldQueue(remember));
  return adoptOrphans(true);
}
onWorkersForgotten((gone, owner) => {
  for (const r of all()) {
    if (gone(r.worker) || (owner && r.cloud === owner && r.state === 'accepted')) leave(r);
    else if (owner && r.cloud === owner) change(r.id, [r.state], () => ({ cloud: undefined }), r.token, false, true);
  }
});
