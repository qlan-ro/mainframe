/**
 * A record on its way into a message box: Edit, the pencil, a Stop, or what a closed window left halfway. The record
 * stays until all of it is in, and the box is checked again after every wait.
 */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { samePlace } from '@/features/sessions/new-thread/draft-place';
import { sayRemoved } from '@/features/sessions/new-thread/move-draft';
import { getDraftConfig, patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { getAttachment } from '@/lib/api/attachments';
import { queuedMessageStatus, type QueueTakeBack } from '@/lib/api/chats';

import { mfToast } from '@/lib/toast';
import type { DraftCapture, DraftItem } from '../composer/draft-content/draft-content-store';
import { useFileReferences } from '../file-reference/file-reference-store';
import { accept, change, drop, getRecord, reserve, isHere } from './outbox';
import { givenBack, type OutboxRecord, type OutboxState } from './record';
import { restoreWhole, type DraftComposer, type RestorableDraft } from './restore-draft';
import { draftOfSent, imageOf, type LoadedFile } from './sent-text';

export interface BoxHost {
  port: number;
  chat?: string;
  threadId: string;
  composer: DraftComposer;
  current: () => boolean;
  takeQueued: (messageId: string) => Promise<QueueTakeBack>;
  askBack: (ref: QueuedMessageRef) => Promise<string>;
}

const toFile = (name: string, type: string, data: string): LoadedFile => ({
  file: new File([Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0))], name, { type }),
  data,
});

type LoadedFiles = ReadonlyMap<string, LoadedFile>;

async function loadFiles(port: number, chat: string, ids: readonly string[]): Promise<LoadedFiles> {
  const load = async (id: string) => {
    const { name, mediaType, data } = await getAttachment(port, chat, id);
    return [id, toFile(name, mediaType, data)] as const;
  };
  return new Map(await Promise.all(ids.map(load)));
}

/** What went out with it, in that order: the pictures of its captures, then its files. */
async function filesOf({ message, chat }: OutboxRecord, port: number, loaded?: LoadedFiles): Promise<LoadedFile[]> {
  const uploaded = message?.attachmentIds ?? [];
  if (uploaded.length === 0) return (message?.attachments ?? []).map((f) => toFile(f.name, f.mediaType, f.data));
  const files = uploaded.every((id) => loaded?.has(id)) ? loaded! : await loadFiles(port, chat, uploaded);
  return uploaded.flatMap((id) => files.get(id) ?? []);
}

const isCapture = (item: DraftItem): item is DraftCapture => item.kind === 'capture';

/** What the message was written as; else what went out, with its files. */
async function draftOf(record: OutboxRecord, filesOf: () => Promise<LoadedFile[]>): Promise<RestorableDraft> {
  const { draft, message, lost } = record;
  const captures = draft?.items.filter(isCapture) ?? [];
  const sent = message?.attachmentIds?.length || message?.attachments?.length || 0;
  const here = captures.filter(({ imageDataUrl }) => imageDataUrl !== '').length;
  if (draft && here === captures.length && here + draft.attachments.length >= sent) return draft;
  const files = await filesOf();
  if (!draft) return draftOfSent(message?.text ?? '', files);
  if (files.length >= captures.length) {
    const pictures = new Map(captures.map(({ id }, index) => [id, imageOf(files[index]!)]));
    const items = draft.items.map((item) =>
      isCapture(item) ? { ...item, imageDataUrl: pictures.get(item.id)! } : item,
    );
    return { ...draft, items, attachments: files.slice(captures.length).map(({ file }) => file) };
  }
  // The pictures are gone; what was written about them is not.
  const notes = lost ? captures.flatMap(({ note }) => note || []) : [];
  const items = draft.items.filter((item) => !isCapture(item));
  return { ...draft, items, text: [draft.text, ...notes].filter(Boolean).join('\n\n') };
}

/** The draft may run elsewhere now: what belongs to the old place stays there, as when it moved. */
function fitted(threadId: string, { setup }: OutboxRecord, draft: RestorableDraft) {
  const here = getDraftConfig(threadId);
  if (setup?.task && here && !here.task && samePlace(setup, here)) {
    const task = { taskKey: setup.taskKey, task: setup.task };
    return { draft, then: () => patchDraftConfig(threadId, task) };
  }
  const text = [draft.text, setup?.task?.prompt].filter(Boolean).join('\n\n');
  if (!setup || !here || samePlace(setup, here)) return { draft: { ...draft, text } };
  const { items, references } = draft;
  const then = () => sayRemoved(threadId, { items: [...items], references: { ...references } }, setup);
  return { draft: { ...draft, text, items: [], references: {} }, then };
}

async function place(
  host: BoxHost,
  record: OutboxRecord,
  at: 'above' | 'below',
  loaded?: LoadedFiles,
): Promise<boolean> {
  const { threadId, composer, port } = host;
  const act = reserve(record.id, [record.state], () => ({}), !record.unsaved);
  if (!act) return false;
  try {
    // Removed meanwhile, it must not turn up in the box.
    const current = () => host.current() && isHere(record) && act.current();
    let files: LoadedFile[] | undefined;
    const load = async () => (files = await filesOf(record, port, loaded));
    const { draft, then } = fitted(threadId, record, await draftOf(record, load));
    if (!current() || !(await restoreWhole(threadId, composer, draft, { place: at, current }))) return false;
    then?.();
    const reference = record.message?.sendMeta?.turnContext?.fileReference;
    if (reference) useFileReferences.getState().choose(threadId, { reference, workerId: record.worker });
    // With their bytes, by which a move later knows the files the daemon has.
    const attachments = files?.map(({ file: { name, type }, data }) => ({ name, mediaType: type, data }));
    const { message } = record;
    act.finish({
      state: 'placed',
      message: message && attachments ? { ...message, attachments } : message,
    });
    return true;
  } finally {
    act.release();
  }
}

/** Edit. Resolves true once the whole message is in the box; until then its row stays. */
export async function editRecord(host: BoxHost, id: string, at: 'above' | 'below'): Promise<boolean> {
  const r = getRecord(id);
  if (!r || !isHere(r, host.chat ?? host.threadId) || !['failed', 'uncertain', 'returned'].includes(r.state))
    return false;
  return place(host, r, at);
}

const FILES_LOST = { state: 'failed', reason: 'its files could not be loaded.' } as const;

/** A Stop's messages, or those of a window that closed. */
async function bringBack(host: BoxHost, id: string, loaded?: LoadedFiles): Promise<void> {
  const record = getRecord(id);
  if (!record || !isHere(record, host.chat ?? host.threadId) || !['asking', 'returned'].includes(record.state)) return;
  const due = record.state === 'asking' ? await asked(host, record) : record;
  if (!due) return;
  await place(host, due, 'below', loaded).catch((error: unknown) => {
    console.warn('[outbox] could not load the files of a returned message', { id, error });
    change(id, ['returned'], () => FILES_LOST);
  });
}

/** In the order they were written. An open window brings back what it asked for itself. True: it had some to bring. */
export async function collect(host: BoxHost, records: readonly OutboxRecord[]): Promise<boolean> {
  const due = records.filter(
    ({ state, stopped, resuming }) => state === 'returned' || (state === 'asking' && (stopped || resuming)),
  );
  for (const { id } of due) if (host.current()) await bringBack(host, id);
  return due.length > 0;
}

type Verdict =
  | { kind: 'back'; message?: Pick<QueuedMessageRef, 'content' | 'attachmentIds'> }
  | { kind: 'sent' | 'queued' | 'unsure' | 'gone' };

async function verdictOn(host: BoxHost, record: OutboxRecord): Promise<Verdict> {
  const { chat, messageId = '' } = record;
  let missing = false;
  try {
    const reply = await host.takeQueued(messageId);
    if (reply.outcome === 'cancelled') return { kind: 'back', message: reply.message };
    missing = reply.outcome === 'not_found';
    if (reply.outcome === 'sent') return { kind: 'sent' };
  } catch (error) {
    console.warn('[outbox] taking a message back failed', { chat, messageId, error });
  }
  try {
    if (!isHere(record)) return { kind: 'unsure' };
    const { state } = await queuedMessageStatus(host.port, chat, messageId);
    if (state === 'not_found' && missing && !record.resuming) return { kind: 'gone' };
    return { kind: state === 'delivered' ? 'sent' : state === 'queued' ? 'queued' : 'unsure' };
  } catch (error) {
    console.warn('[outbox] could not ask where a message stands', { chat, messageId, error });
    return { kind: 'unsure' };
  }
}

const ASKING: readonly OutboxState[] = ['asking'];

/** The daemon settles the race with delivery: only what it took out of its queue comes back. */
async function asked(
  host: BoxHost,
  record: OutboxRecord,
  act = reserve(record.id, ASKING, () => ({}), true),
): Promise<OutboxRecord | undefined> {
  if (!act) return;
  const verdict = await verdictOn(host, record);
  if (!act.current()) return;
  const { id } = record;
  if (verdict.kind === 'back') {
    const { message } = verdict;
    return act.finish({
      ...{ state: 'returned', key: crypto.randomUUID(), written: undefined, maybe: undefined },
      ...(message && givenBack(record, message)),
    });
  }
  if (verdict.kind === 'unsure') act.finish({ state: 'uncertain', maybe: true });
  else if (verdict.kind === 'sent') accept(id, act.token);
  else if (verdict.kind === 'gone') drop(id, ASKING, act.token);
  else act.finish({ state: 'sending', inQueue: true, written: true, queued: undefined, stopped: undefined });
  if (verdict.kind === 'sent') {
    mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
  } else if (verdict.kind === 'queued') {
    mfToast.error('Could not take the message back', { description: 'It is still queued.' });
  }
  return undefined;
}

/** The pencil on a queue row. Its files come first: a message that cannot be edited stays in the queue. */
export async function takeBack(host: BoxHost, ref: QueuedMessageRef): Promise<void> {
  if (!host.current() || ref.chatId !== (host.chat ?? host.threadId)) return;
  const id = await host.askBack(ref);
  const act = reserve(id, ASKING, () => ({}), true);
  if (!act) return;
  try {
    if (!host.current() || !isHere(act.held)) return;
    const loaded = await loadFiles(host.port, ref.chatId, ref.attachmentIds ?? []);
    if (!act.current() || !host.current() || !isHere(act.held)) return;
    if (await asked(host, act.held, act)) await bringBack(host, id, loaded);
  } finally {
    if (act.current()) act.finish({ state: 'sending', inQueue: true, written: true, queued: undefined });
  }
}
