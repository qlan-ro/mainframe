/**
 * A record on its way into a message box: Edit, the pencil, a Stop, or what a closed window left halfway. The record
 * stays until all of it is in, and the box is checked again after every wait.
 */
import type { QueuedMessageRef } from '@qlan-ro/mainframe-types';
import { samePlace, watchPlace } from '@/features/sessions/new-thread/draft-place';
import { sayRemoved } from '@/features/sessions/new-thread/move-draft';
import { getDraftConfig, patchDraftConfig } from '@/features/sessions/runtime/draft-config';
import { getAttachment } from '@/lib/api/attachments';
import { queuedMessageStatus, type QueueTakeBack } from '@/lib/api/chats';

import { mfToast } from '@/lib/toast';
import type { DraftCapture, DraftItem } from '../composer/draft-content/draft-content-store';
import { useFileReferences } from '../file-reference/file-reference-store';
import { accept, change, consumeAnswer, getRecord, OutboxSaveError, reserve, isHere, useOutbox } from './outbox';
import { givenBack, type OutboxRecord } from './record';
import { readFiles, restoreDraft, type DraftComposer, type RestorableDraft } from './restore-draft';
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
function fitted(threadId: string, { setup, message, worker }: OutboxRecord, draft: RestorableDraft) {
  const here = getDraftConfig(threadId);
  if ((setup?.task || setup?.taskKey) && here && !here.task && !here.taskKey && samePlace(setup, here)) {
    const task = { taskKey: setup.taskKey, task: setup.task };
    return { draft, then: () => patchDraftConfig(threadId, task) };
  }
  const text = [draft.text, setup?.task?.prompt].filter(Boolean).join('\n\n');
  if (!setup || !here || samePlace(setup, here)) return { draft: { ...draft, text } };
  const { items, references } = draft;
  const reference = message?.sendMeta?.turnContext?.fileReference;
  const then = () =>
    sayRemoved(
      threadId,
      { items: [...items], references: { ...references } },
      setup,
      reference && { reference, workerId: worker },
    );
  return { draft: { ...draft, text, items: [], references: {} }, then };
}

function reserveEdit(record: OutboxRecord) {
  const act = reserve(record.id, [record.state], () => ({}), !record.unsaved || record.state === 'asking');
  if (!act && getRecord(record.id) === record && !record.token) mfToast.error(new OutboxSaveError().message);
  return act;
}

async function place(
  host: BoxHost,
  record: OutboxRecord,
  at: 'above' | 'below',
  loaded?: LoadedFiles,
): Promise<boolean> {
  const { threadId, composer, port } = host;
  const stillHere = watchPlace(threadId, record.chat);
  const act = reserveEdit(record);
  if (!act) return false;
  try {
    // Removed meanwhile, it must not turn up in the box.
    const current = () =>
      stillHere() && host.current() && isHere(record) && act.current() && !getRecord(record.id)?.answer;
    let files: LoadedFile[] | undefined;
    const load = async () => (files = await filesOf(record, port, loaded));
    const { draft, then } = fitted(threadId, record, await draftOf(record, load));
    if (!current()) return false;
    const ready = await readFiles(draft.attachments);
    if (!current()) return false;
    restoreDraft(threadId, composer, { ...draft, attachments: ready }, at);
    then?.();
    const reference = record.message?.sendMeta?.turnContext?.fileReference;
    if (reference && (!record.setup || !getDraftConfig(threadId) || samePlace(record.setup, getDraftConfig(threadId)!)))
      useFileReferences.getState().choose(threadId, { reference, workerId: record.worker });
    // With their bytes, by which a move later knows the files the daemon has.
    const attachments = files?.map(({ file: { name, type }, data }) => ({ name, mediaType: type, data }));
    const { message } = record;
    act.finish({
      state: 'placed',
      ...(getDraftConfig(threadId)?.temporary && { temporary: true }),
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
  | { kind: 'sent' }
  | { kind: 'queued' | 'unsure' | 'missing'; answered: boolean };

function waitForPrompt(id: string) {
  if (!getRecord(id)?.pending) return;
  return new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const timer = setTimeout(done, 2_000);
    const off = useOutbox.subscribe(() => {
      if (!getRecord(id)?.pending) done();
    });
  });
}

async function verdictOn(host: BoxHost, record: OutboxRecord): Promise<Verdict> {
  const { chat, messageId = '' } = record;
  let answered = false;
  try {
    const reply = await host.takeQueued(messageId);
    if (reply.outcome === 'cancelled') return { kind: 'back', message: reply.message };
    if (reply.outcome === 'sent') return { kind: 'sent' };
    answered = !record.resuming;
  } catch (error) {
    console.warn('[outbox] taking a message back failed', { chat, messageId, error });
  }
  try {
    if (!isHere(record)) return { kind: 'unsure', answered };
    const { state } = await queuedMessageStatus(host.port, chat, messageId);
    if (state === 'not_found') {
      await waitForPrompt(record.id);
      return { kind: 'missing', answered };
    }
    if (state === 'delivered') return { kind: 'sent' };
    return { kind: state === 'queued' ? 'queued' : 'unsure', answered };
  } catch (error) {
    console.warn('[outbox] could not ask where a message stands', { chat, messageId, error });
    return { kind: 'unsure', answered };
  }
}

function returnedFields(now: OutboxRecord, verdict: Verdict) {
  const message = verdict.kind === 'back' && verdict.message;
  const pending = verdict.kind === 'missing' ? now.pending : undefined;
  return {
    state: 'returned',
    key: pending ? now.key : crypto.randomUUID(),
    written: undefined,
    maybe: undefined,
    pending,
    returnOnRemoval: verdict.kind === 'missing' && !verdict.answered ? pending : undefined,
    answer: undefined,
    stopped: now.answer === 'back' ? true : now.stopped,
    ...(message && givenBack(now, message)),
  } as const;
}

async function asked(
  host: BoxHost,
  record: OutboxRecord,
  act = reserveEdit(record),
): Promise<OutboxRecord | undefined> {
  if (!act) return;
  const { id } = record;
  try {
    const verdict = await verdictOn(host, record);
    const now = getRecord(id);
    if (!now || !act.current()) return;
    if (verdict.kind === 'sent' || now.answer === 'sent') {
      accept(id, act.token);
      mfToast.info('This message was already sent', { description: 'It is part of the conversation now.' });
    } else if (verdict.kind !== 'back' && verdict.answered && now.answer === 'removed') {
      consumeAnswer(id, act.token);
    } else if (
      verdict.kind === 'back' ||
      now.answer === 'back' ||
      now.answer === 'taken' ||
      now.answer === 'removed' ||
      verdict.kind === 'missing'
    ) {
      return act.finish(returnedFields(now, verdict));
    } else if (verdict.kind === 'queued') {
      act.finish({
        state: 'sending',
        inQueue: true,
        written: true,
        queued: undefined,
        stopped: undefined,
        answer: undefined,
        returnOnRemoval: undefined,
        resuming: undefined,
      });
      mfToast.error('Could not take the message back', { description: 'It is still queued.' });
    } else if (!consumeAnswer(id, act.token)) {
      act.finish({ state: 'uncertain', maybe: true, returnOnRemoval: verdict.answered ? undefined : now.pending });
    }
  } finally {
    act.release();
  }
}

/** The pencil on a queue row. Its files come first: a message that cannot be edited stays in the queue. */
export async function takeBack(host: BoxHost, ref: QueuedMessageRef): Promise<void> {
  if (!host.current() || ref.chatId !== (host.chat ?? host.threadId)) return;
  const id = await host.askBack(ref);
  const record = getRecord(id);
  if (record?.state !== 'asking') return;
  const act = reserveEdit(record);
  if (!act) {
    if (!consumeAnswer(id))
      change(id, ['asking'], () => ({ state: 'sending', inQueue: true, written: true, queued: undefined }));
    return;
  }
  try {
    if (!host.current() || !isHere(act.held)) return;
    const loaded = await loadFiles(host.port, ref.chatId, ref.attachmentIds ?? []);
    if (!act.current() || !host.current() || !isHere(act.held)) return;
    if (await asked(host, act.held, act)) await bringBack(host, id, loaded);
  } finally {
    if (act.current() && !consumeAnswer(id, act.token))
      act.finish({ state: 'sending', inQueue: true, written: true, queued: undefined });
  }
}
